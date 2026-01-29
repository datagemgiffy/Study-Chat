from fastapi import FastAPI, APIRouter, WebSocket, WebSocketDisconnect, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import json
import random
import string
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import Dict, List, Set, Optional
import uuid
from datetime import datetime, timezone
import aiofiles
import asyncio

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Uploads directory
UPLOADS_DIR = ROOT_DIR / "uploads"
UPLOADS_DIR.mkdir(exist_ok=True)

# Room management - in memory (rooms are temporary)
class Room:
    def __init__(self, code: str, creator_name: str):
        self.code = code
        self.created_at = datetime.now(timezone.utc)
        self.participants: Dict[str, WebSocket] = {}  # name -> websocket
        self.messages: List[dict] = []

rooms: Dict[str, Room] = {}

def generate_room_code(length: int = 6) -> str:
    """Generate a short alphanumeric room code"""
    chars = string.ascii_uppercase + string.digits
    while True:
        code = ''.join(random.choices(chars, k=length))
        if code not in rooms:
            return code

class RoomCreate(BaseModel):
    creator_name: str

class RoomJoin(BaseModel):
    room_code: str
    user_name: str

class RoomResponse(BaseModel):
    room_code: str
    participants: List[str]

# API Routes
@api_router.get("/")
async def root():
    return {"message": "StudySync API"}

@api_router.post("/rooms/create")
async def create_room(data: RoomCreate):
    code = generate_room_code()
    rooms[code] = Room(code=code, creator_name=data.creator_name)
    return {"room_code": code}

@api_router.get("/rooms/{room_code}/exists")
async def check_room_exists(room_code: str):
    exists = room_code.upper() in rooms
    return {"exists": exists}

@api_router.post("/upload")
async def upload_file(file: UploadFile = File(...), room_code: str = ""):
    """Upload a file and return the URL"""
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file provided")
    
    # Generate unique filename
    ext = Path(file.filename).suffix
    unique_name = f"{uuid.uuid4().hex}{ext}"
    file_path = UPLOADS_DIR / unique_name
    
    # Save file
    async with aiofiles.open(file_path, 'wb') as f:
        content = await file.read()
        await f.write(content)
    
    return {
        "filename": file.filename,
        "url": f"/api/uploads/{unique_name}",
        "size": len(content)
    }

@api_router.get("/uploads/{filename}")
async def get_uploaded_file(filename: str):
    file_path = UPLOADS_DIR / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(file_path)

# WebSocket for real-time chat and WebRTC signaling
@api_router.websocket("/ws/{room_code}/{user_name}")
async def websocket_endpoint(websocket: WebSocket, room_code: str, user_name: str):
    room_code = room_code.upper()
    
    # Check if room exists
    if room_code not in rooms:
        await websocket.close(code=4004, reason="Room not found")
        return
    
    room = rooms[room_code]
    
    # Check for duplicate names
    if user_name in room.participants:
        user_name = f"{user_name}_{random.randint(100, 999)}"
    
    await websocket.accept()
    room.participants[user_name] = websocket
    
    # Notify all participants about new user
    await broadcast_to_room(room_code, {
        "type": "user_joined",
        "user": user_name,
        "participants": list(room.participants.keys())
    })
    
    # Send chat history to new user
    await websocket.send_json({
        "type": "chat_history",
        "messages": room.messages[-50:]  # Last 50 messages
    })
    
    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type", "")
            
            if msg_type == "chat_message":
                message = {
                    "id": str(uuid.uuid4()),
                    "type": "chat_message",
                    "user": user_name,
                    "content": data.get("content", ""),
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "file": data.get("file")
                }
                room.messages.append(message)
                await broadcast_to_room(room_code, message)
            
            elif msg_type in ["webrtc_offer", "webrtc_answer", "webrtc_ice_candidate"]:
                # WebRTC signaling - forward to specific user
                target = data.get("target")
                if target and target in room.participants:
                    data["from"] = user_name
                    await room.participants[target].send_json(data)
            
            elif msg_type == "call_start":
                # Notify all that a call started
                await broadcast_to_room(room_code, {
                    "type": "call_start",
                    "user": user_name
                }, exclude=user_name)
            
            elif msg_type == "call_end":
                # Notify all that user left call
                await broadcast_to_room(room_code, {
                    "type": "call_end",
                    "user": user_name
                })
            
            elif msg_type == "screen_share_start":
                await broadcast_to_room(room_code, {
                    "type": "screen_share_start",
                    "user": user_name
                })
            
            elif msg_type == "screen_share_stop":
                await broadcast_to_room(room_code, {
                    "type": "screen_share_stop",
                    "user": user_name
                })
                
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logging.error(f"WebSocket error: {e}")
    finally:
        # Clean up on disconnect
        if user_name in room.participants:
            del room.participants[user_name]
        
        # Notify others
        if room_code in rooms and rooms[room_code].participants:
            await broadcast_to_room(room_code, {
                "type": "user_left",
                "user": user_name,
                "participants": list(rooms[room_code].participants.keys())
            })
        
        # Delete room if empty
        if room_code in rooms and len(rooms[room_code].participants) == 0:
            del rooms[room_code]
            logging.info(f"Room {room_code} deleted - all participants left")

async def broadcast_to_room(room_code: str, message: dict, exclude: str = None):
    """Send message to all participants in a room"""
    if room_code not in rooms:
        return
    
    room = rooms[room_code]
    disconnected = []
    
    for name, ws in room.participants.items():
        if exclude and name == exclude:
            continue
        try:
            await ws.send_json(message)
        except Exception:
            disconnected.append(name)
    
    # Clean up disconnected
    for name in disconnected:
        if name in room.participants:
            del room.participants[name]

# Include the router
app.include_router(api_router)

# Serve static files from frontend/public
FRONTEND_DIR = ROOT_DIR.parent / "frontend" / "public"

@app.get("/")
async def serve_index():
    return FileResponse(FRONTEND_DIR / "index.html")

@app.get("/{path:path}")
async def serve_static(path: str):
    file_path = FRONTEND_DIR / path
    if file_path.exists() and file_path.is_file():
        return FileResponse(file_path)
    # For SPA routing, return index.html
    return FileResponse(FRONTEND_DIR / "index.html")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
