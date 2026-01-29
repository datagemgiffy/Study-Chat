# StudySync - Minimal Study Chat App PRD

## Original Problem Statement
Build an EXTREMELY MINIMAL chat app, similar to Google Chat but with a more minimal aesthetic. Built for studying, no login required, all chat rooms are temporary but anyone can join with the code. Once everyone leaves, the chat room auto-deletes. Features: group video calls with WebRTC, screen sharing, text chat during calls, file sharing, short alphanumeric room codes. Code in vanilla HTML, JS, and CSS style.

## Architecture
- **Frontend**: React (styled minimally like vanilla HTML/CSS/JS)
- **Backend**: FastAPI with WebSocket support
- **Database**: In-memory room storage (temporary rooms by design)
- **Video**: WebRTC peer-to-peer with STUN servers
- **File Storage**: Local uploads directory

## User Personas
1. **Students**: Need quick, no-friction study rooms without account creation
2. **Study Groups**: Share room codes to collaborate temporarily
3. **Tutors**: Create ephemeral sessions without lasting data

## Core Requirements (Static)
- [x] No login/authentication required
- [x] Temporary chat rooms with auto-delete when empty
- [x] Short alphanumeric room codes (6 characters)
- [x] Real-time text messaging via WebSocket
- [x] File/image sharing (max 10MB)
- [x] Group video calls via WebRTC
- [x] Screen sharing capability
- [x] Minimal, study-focused aesthetic

## What's Been Implemented
**Date: 2025-01-29**
- Landing page with create/join room functionality
- Real-time chat with WebSocket
- File upload and sharing
- WebRTC video calls with mic/camera toggle
- Screen sharing
- Room code copying
- Auto-delete rooms when empty
- Participant list with online indicators
- Toast notifications

## Tech Stack
- React 19 (minimal SPA approach)
- FastAPI backend with WebSocket
- WebRTC for peer-to-peer video
- Phosphor Icons
- DM Sans + Manrope fonts

## API Endpoints
- `POST /api/rooms/create` - Create new room
- `GET /api/rooms/{code}/exists` - Check room exists
- `POST /api/upload` - Upload file
- `GET /api/uploads/{filename}` - Get uploaded file
- `WS /api/ws/{room_code}/{user_name}` - WebSocket connection

## Prioritized Backlog

### P0 (Critical) - DONE
- [x] Room creation and joining
- [x] Real-time messaging
- [x] Video calls with WebRTC

### P1 (Important) - DONE
- [x] Screen sharing
- [x] File sharing
- [x] Auto-delete empty rooms

### P2 (Nice to Have) - Future
- [ ] Mobile responsive sidebar toggle
- [ ] Message reactions
- [ ] Typing indicators
- [ ] Sound notifications
- [ ] Dark mode toggle

## Next Tasks
1. Add typing indicators
2. Implement mobile sidebar toggle
3. Add sound notifications for new messages
4. Consider adding session persistence via cookies
