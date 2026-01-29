# StudySync - Minimal Study Chat App

A minimal, ephemeral chat application for studying together. No login required.

## Features
- 🚀 No login required - just enter your name
- 💬 Real-time messaging via WebSocket
- 📹 Group video calls with WebRTC
- 🖥️ Screen sharing
- 📎 File sharing (up to 10MB)
- 🔗 Share room codes to invite others
- 🗑️ Rooms auto-delete when everyone leaves

## Tech Stack
- **Frontend**: React 19 with minimal styling
- **Backend**: FastAPI with WebSocket support
- **Video**: WebRTC peer-to-peer
- **Database**: In-memory (ephemeral by design)

## Local Development

### Backend
```bash
cd backend
pip install -r requirements.txt
uvicorn server:app --reload --port 8001
```

### Frontend
```bash
cd frontend
yarn install
yarn start
```

## Deployment to Fly.io

### Prerequisites
1. Install [flyctl](https://fly.io/docs/hands-on/install-flyctl/)
2. Login: `fly auth login`

### Deploy
```bash
# First time setup
fly launch --no-deploy

# Deploy the app
fly deploy

# Set secrets (if needed)
fly secrets set MONGO_URL="your-mongo-url"
```

### Environment Variables
- `MONGO_URL` - MongoDB connection string (optional, uses in-memory by default)
- `CORS_ORIGINS` - Allowed CORS origins (default: *)

## Project Structure
```
├── backend/
│   ├── server.py      # FastAPI application
│   ├── requirements.txt
│   └── .env
├── frontend/
│   ├── src/
│   │   ├── App.js     # Main React component
│   │   └── App.css    # Styles
│   └── public/
├── Dockerfile         # Production container
├── fly.toml          # Fly.io configuration
└── README.md
```

## License
MIT
