import { useState, useEffect, useRef, useCallback } from "react";
import "./App.css";

// Use relative URL in production, env var in development
const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || '';

// ICE servers for WebRTC
const iceServers = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]
};

function App() {
  // State
  const [currentPage, setCurrentPage] = useState('landing'); // 'landing' or 'chat'
  const [userName, setUserName] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [currentRoom, setCurrentRoom] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [toasts, setToasts] = useState([]);
  
  // Video call state
  const [isInCall, setIsInCall] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState({});
  
  // Refs
  const wsRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const peerConnectionsRef = useRef({});
  const localVideoRef = useRef(null);
  const chatMessagesRef = useRef(null);
  const fileInputRef = useRef(null);
  const currentUserRef = useRef(null);

  // Toast helper
  const showToast = useCallback((message, type = 'success') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3000);
  }, []);

  // Scroll to bottom of messages
  useEffect(() => {
    if (chatMessagesRef.current) {
      chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight;
    }
  }, [messages]);

  // Check URL for room code on mount
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const room = urlParams.get('room');
    if (room) {
      setRoomCode(room.toUpperCase());
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      endCall();
    };
  }, []);

  // WebSocket message handler
  const handleWebSocketMessage = useCallback((data) => {
    switch (data.type) {
      case 'user_joined':
        setParticipants(data.participants);
        addSystemMessage(`${data.user} joined the room`);
        break;
        
      case 'user_left':
        setParticipants(data.participants);
        addSystemMessage(`${data.user} left the room`);
        if (peerConnectionsRef.current[data.user]) {
          peerConnectionsRef.current[data.user].close();
          delete peerConnectionsRef.current[data.user];
          setRemoteStreams(prev => {
            const newStreams = { ...prev };
            delete newStreams[data.user];
            return newStreams;
          });
        }
        break;
        
      case 'chat_history':
        setMessages(data.messages.map(msg => ({ ...msg, isHistory: true })));
        break;
        
      case 'chat_message':
        setMessages(prev => [...prev, data]);
        break;
        
      case 'call_start':
        if (localStreamRef.current) {
          createPeerConnection(data.user, true);
        }
        break;
        
      case 'call_end':
        if (peerConnectionsRef.current[data.user]) {
          peerConnectionsRef.current[data.user].close();
          delete peerConnectionsRef.current[data.user];
          setRemoteStreams(prev => {
            const newStreams = { ...prev };
            delete newStreams[data.user];
            return newStreams;
          });
        }
        break;
        
      case 'webrtc_offer':
        handleOffer(data);
        break;
        
      case 'webrtc_answer':
        handleAnswer(data);
        break;
        
      case 'webrtc_ice_candidate':
        handleIceCandidate(data);
        break;
        
      case 'screen_share_start':
        showToast(`${data.user} started screen sharing`);
        break;
        
      case 'screen_share_stop':
        showToast(`${data.user} stopped screen sharing`);
        break;
        
      default:
        break;
    }
  }, [showToast]);

  const addSystemMessage = (text) => {
    setMessages(prev => [...prev, { type: 'system', content: text, id: Date.now() }]);
  };

  // Room functions
  const createRoom = async () => {
    if (!userName.trim()) {
      showToast('Please enter your name', 'error');
      return;
    }
    
    try {
      const response = await fetch(`${BACKEND_URL}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ creator_name: userName })
      });
      
      const data = await response.json();
      if (data.room_code) {
        connectToRoom(data.room_code, userName);
      }
    } catch (error) {
      console.error('Error creating room:', error);
      showToast('Failed to create room', 'error');
    }
  };

  const joinRoom = async (e) => {
    e.preventDefault();
    
    if (!userName.trim()) {
      showToast('Please enter your name', 'error');
      return;
    }
    
    if (!roomCode.trim()) {
      showToast('Please enter a room code', 'error');
      return;
    }
    
    try {
      const response = await fetch(`${BACKEND_URL}/api/rooms/${roomCode.toUpperCase()}/exists`);
      const data = await response.json();
      
      if (data.exists) {
        connectToRoom(roomCode.toUpperCase(), userName);
      } else {
        showToast('Room not found', 'error');
      }
    } catch (error) {
      console.error('Error joining room:', error);
      showToast('Failed to join room', 'error');
    }
  };

  const connectToRoom = (code, user) => {
    setCurrentRoom(code);
    currentUserRef.current = user;
    
    window.history.pushState({}, '', `?room=${code}`);
    
    // Build WebSocket URL - use current host if BACKEND_URL is empty (production)
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsHost = BACKEND_URL ? BACKEND_URL.replace(/^https?:\/\//, '') : window.location.host;
    const wsUrl = `${wsProtocol}//${wsHost}/api/ws/${code}/${user}`;
    
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    
    ws.onopen = () => {
      console.log('WebSocket connected');
      setCurrentPage('chat');
    };
    
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      handleWebSocketMessage(data);
    };
    
    ws.onclose = (event) => {
      console.log('WebSocket closed:', event.code, event.reason);
      if (event.code === 4004) {
        showToast('Room not found or deleted', 'error');
        leaveRoom();
      }
    };
    
    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
      showToast('Connection error', 'error');
    };
  };

  const leaveRoom = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    endCall();
    setCurrentPage('landing');
    setCurrentRoom(null);
    setParticipants([]);
    setMessages([]);
    window.history.pushState({}, '', window.location.pathname);
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(currentRoom).then(() => {
      showToast('Room code copied!');
    });
  };

  // Chat functions
  const sendMessage = (e) => {
    e.preventDefault();
    if (!chatInput.trim() || !wsRef.current) return;
    
    wsRef.current.send(JSON.stringify({
      type: 'chat_message',
      content: chatInput
    }));
    
    setChatInput('');
  };

  const handleFileSelect = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    
    if (file.size > 10 * 1024 * 1024) {
      showToast('File too large (max 10MB)', 'error');
      return;
    }
    
    const formData = new FormData();
    formData.append('file', file);
    formData.append('room_code', currentRoom);
    
    try {
      const response = await fetch(`${BACKEND_URL}/api/upload`, {
        method: 'POST',
        body: formData
      });
      
      const data = await response.json();
      
      if (data.url) {
        wsRef.current.send(JSON.stringify({
          type: 'chat_message',
          content: '',
          file: {
            filename: data.filename,
            url: `${BACKEND_URL}${data.url}`
          }
        }));
      }
    } catch (error) {
      console.error('Error uploading file:', error);
      showToast('Failed to upload file', 'error');
    }
    
    event.target.value = '';
  };

  // WebRTC functions
  const startVideoCall = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true
      });
      
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      
      setIsInCall(true);
      
      wsRef.current.send(JSON.stringify({ type: 'call_start' }));
      
      participants.filter(p => p !== currentUserRef.current).forEach(participant => {
        createPeerConnection(participant, true);
      });
      
    } catch (error) {
      console.error('Error starting call:', error);
      showToast('Could not access camera/microphone', 'error');
    }
  };

  const createPeerConnection = (peerName, createOffer = false) => {
    if (peerConnectionsRef.current[peerName]) {
      peerConnectionsRef.current[peerName].close();
    }
    
    const pc = new RTCPeerConnection(iceServers);
    peerConnectionsRef.current[peerName] = pc;
    
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        pc.addTrack(track, localStreamRef.current);
      });
    }
    
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(track => {
        pc.addTrack(track, screenStreamRef.current);
      });
    }
    
    pc.onicecandidate = (event) => {
      if (event.candidate && wsRef.current) {
        wsRef.current.send(JSON.stringify({
          type: 'webrtc_ice_candidate',
          target: peerName,
          candidate: event.candidate
        }));
      }
    };
    
    pc.ontrack = (event) => {
      setRemoteStreams(prev => ({
        ...prev,
        [peerName]: event.streams[0]
      }));
    };
    
    if (createOffer) {
      pc.createOffer()
        .then(offer => pc.setLocalDescription(offer))
        .then(() => {
          wsRef.current.send(JSON.stringify({
            type: 'webrtc_offer',
            target: peerName,
            offer: pc.localDescription
          }));
        });
    }
    
    return pc;
  };

  const handleOffer = async (data) => {
    if (!localStreamRef.current) {
      await startVideoCall();
    }
    
    const pc = createPeerConnection(data.from, false);
    
    await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    
    wsRef.current.send(JSON.stringify({
      type: 'webrtc_answer',
      target: data.from,
      answer: pc.localDescription
    }));
  };

  const handleAnswer = async (data) => {
    const pc = peerConnectionsRef.current[data.from];
    if (pc) {
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
    }
  };

  const handleIceCandidate = async (data) => {
    const pc = peerConnectionsRef.current[data.from];
    if (pc) {
      await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
    }
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    
    const audioTrack = localStreamRef.current.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setIsMicMuted(!audioTrack.enabled);
    }
  };

  const toggleVideo = () => {
    if (!localStreamRef.current) return;
    
    const videoTrack = localStreamRef.current.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsVideoOff(!videoTrack.enabled);
    }
  };

  const toggleScreenShare = async () => {
    if (!isInCall) return;
    
    if (isScreenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach(track => track.stop());
        screenStreamRef.current = null;
      }
      setIsScreenSharing(false);
      wsRef.current.send(JSON.stringify({ type: 'screen_share_stop' }));
      
      Object.values(peerConnectionsRef.current).forEach(pc => {
        const senders = pc.getSenders();
        const videoSender = senders.find(s => s.track?.kind === 'video');
        if (videoSender && localStreamRef.current) {
          videoSender.replaceTrack(localStreamRef.current.getVideoTracks()[0]);
        }
      });
      
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    } else {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true
        });
        
        screenStreamRef.current = stream;
        setIsScreenSharing(true);
        wsRef.current.send(JSON.stringify({ type: 'screen_share_start' }));
        
        const screenTrack = stream.getVideoTracks()[0];
        Object.values(peerConnectionsRef.current).forEach(pc => {
          const senders = pc.getSenders();
          const videoSender = senders.find(s => s.track?.kind === 'video');
          if (videoSender) {
            videoSender.replaceTrack(screenTrack);
          }
        });
        
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        
        screenTrack.onended = () => {
          toggleScreenShare();
        };
        
      } catch (error) {
        console.error('Error sharing screen:', error);
        showToast('Could not share screen', 'error');
      }
    }
  };

  const endCall = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
      localStreamRef.current = null;
    }
    
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(track => track.stop());
      screenStreamRef.current = null;
    }
    
    Object.values(peerConnectionsRef.current).forEach(pc => pc.close());
    peerConnectionsRef.current = {};
    
    setIsInCall(false);
    setIsMicMuted(false);
    setIsVideoOff(false);
    setIsScreenSharing(false);
    setRemoteStreams({});
    
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'call_end' }));
    }
  };

  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Render
  if (currentPage === 'landing') {
    return (
      <main className="landing-container">
        <div className="landing-card">
          <h1 className="logo">StudySync</h1>
          <p className="tagline">Focus together. No login required.</p>
          
          <div className="actions">
            <div className="name-input-group">
              <label htmlFor="user-name-input">Your Name</label>
              <input 
                type="text" 
                id="user-name-input" 
                placeholder="Enter your name" 
                data-testid="user-name-input"
                maxLength={20}
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
              />
            </div>
            
            <button 
              className="btn btn-primary" 
              data-testid="create-room-btn"
              onClick={createRoom}
            >
              <i className="ph ph-plus"></i>
              Create New Room
            </button>
            
            <div className="divider">
              <span>or join existing</span>
            </div>
            
            <form onSubmit={joinRoom} className="join-form">
              <input 
                type="text" 
                placeholder="Enter Room Code" 
                data-testid="room-code-input"
                maxLength={6}
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              />
              <button type="submit" className="btn btn-secondary" data-testid="join-room-btn">
                <i className="ph ph-sign-in"></i>
                Join
              </button>
            </form>
          </div>
        </div>
        
        {/* Toast Container */}
        <div className="toast-container">
          {toasts.map(toast => (
            <div key={toast.id} className={`toast ${toast.type}`}>
              <i className={`ph ${toast.type === 'success' ? 'ph-check-circle' : 'ph-warning-circle'}`}></i>
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      </main>
    );
  }

  return (
    <div className="app-layout">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="room-info">
          <span className="room-label">Room Code</span>
          <code data-testid="room-code-display">{currentRoom}</code>
          <button 
            className="btn-icon" 
            data-testid="copy-code-btn" 
            title="Copy code"
            onClick={copyRoomCode}
          >
            <i className="ph ph-copy"></i>
          </button>
        </div>
        
        <div className="participants-section">
          <h3><i className="ph ph-users"></i> Participants</h3>
          <ul data-testid="participant-list">
            {participants.map(name => (
              <li key={name} className={name === currentUserRef.current ? 'is-you' : ''}>
                {name}
              </li>
            ))}
          </ul>
        </div>
        
        <div className="sidebar-actions">
          <button 
            className="btn btn-accent" 
            data-testid="start-call-btn"
            onClick={startVideoCall}
            disabled={isInCall}
          >
            <i className={`ph ${isInCall ? 'ph-video-camera-slash' : 'ph-video-camera'}`}></i>
            {isInCall ? 'In Call' : 'Start Video Call'}
          </button>
          <button 
            className="btn btn-danger" 
            data-testid="leave-room-btn"
            onClick={leaveRoom}
          >
            <i className="ph ph-sign-out"></i>
            Leave Room
          </button>
        </div>
      </aside>

      {/* Main Chat Area */}
      <main className="chat-area">
        {/* Video Grid */}
        {isInCall && (
          <>
            <div className="video-grid" data-testid="video-grid">
              <div className="video-container">
                <video 
                  ref={localVideoRef} 
                  autoPlay 
                  playsInline 
                  muted 
                  data-testid="local-video"
                />
                <span className="video-label">You</span>
              </div>
              {Object.entries(remoteStreams).map(([name, stream]) => (
                <RemoteVideo key={name} name={name} stream={stream} />
              ))}
            </div>
            
            {/* Call Controls */}
            <div className="call-controls" data-testid="call-controls">
              <button 
                className={`btn-control ${isMicMuted ? 'muted' : ''}`}
                data-testid="toggle-mic-btn" 
                title="Toggle Microphone"
                onClick={toggleMic}
              >
                <i className={`ph ${isMicMuted ? 'ph-microphone-slash' : 'ph-microphone'}`}></i>
              </button>
              <button 
                className={`btn-control ${isVideoOff ? 'muted' : ''}`}
                data-testid="toggle-video-btn" 
                title="Toggle Camera"
                onClick={toggleVideo}
              >
                <i className={`ph ${isVideoOff ? 'ph-video-camera-slash' : 'ph-video-camera'}`}></i>
              </button>
              <button 
                className={`btn-control ${isScreenSharing ? 'active' : ''}`}
                data-testid="share-screen-btn" 
                title="Share Screen"
                onClick={toggleScreenShare}
              >
                <i className="ph ph-monitor"></i>
              </button>
              <button 
                className="btn-control btn-control-danger"
                data-testid="end-call-btn" 
                title="End Call"
                onClick={endCall}
              >
                <i className="ph ph-phone-disconnect"></i>
              </button>
            </div>
          </>
        )}

        {/* Chat Messages */}
        <div 
          ref={chatMessagesRef}
          className="chat-messages" 
          data-testid="chat-messages"
        >
          {messages.map((msg, idx) => {
            if (msg.type === 'system') {
              return (
                <div key={msg.id || idx} className="system-message">
                  {msg.content}
                </div>
              );
            }
            
            const isSelf = msg.user === currentUserRef.current;
            const isImage = msg.file?.filename?.match(/\.(jpg|jpeg|png|gif|webp)$/i);
            
            return (
              <div 
                key={msg.id || idx} 
                className={`message ${isSelf ? 'self' : 'other'}`}
                style={msg.isHistory ? { animation: 'none' } : {}}
              >
                <div className="message-header">
                  <span className="message-sender">{isSelf ? 'You' : msg.user}</span>
                  <span className="message-time">{formatTime(msg.timestamp)}</span>
                </div>
                {msg.content && <div className="message-content">{msg.content}</div>}
                {msg.file && (
                  <div className="message-file">
                    {isImage ? (
                      <img src={msg.file.url} alt={msg.file.filename} />
                    ) : (
                      <a href={msg.file.url} download={msg.file.filename}>
                        <i className="ph ph-file"></i>
                        {msg.file.filename}
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Chat Input */}
        <form className="chat-form" data-testid="chat-form" onSubmit={sendMessage}>
          <input 
            type="file" 
            ref={fileInputRef}
            className="hidden" 
            data-testid="file-input"
            onChange={handleFileSelect}
          />
          <button 
            type="button" 
            className="btn-icon" 
            data-testid="file-share-btn" 
            title="Share file"
            onClick={() => fileInputRef.current?.click()}
          >
            <i className="ph ph-paperclip"></i>
          </button>
          <input 
            type="text" 
            placeholder="Type a message..." 
            data-testid="chat-input"
            autoComplete="off"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
          />
          <button 
            type="submit" 
            className="btn-icon btn-send" 
            data-testid="send-msg-btn" 
            title="Send message"
          >
            <i className="ph ph-paper-plane-right"></i>
          </button>
        </form>
      </main>

      {/* Toast Container */}
      <div className="toast-container">
        {toasts.map(toast => (
          <div key={toast.id} className={`toast ${toast.type}`}>
            <i className={`ph ${toast.type === 'success' ? 'ph-check-circle' : 'ph-warning-circle'}`}></i>
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Remote Video Component
function RemoteVideo({ name, stream }) {
  const videoRef = useRef(null);
  
  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);
  
  return (
    <div className="video-container">
      <video 
        ref={videoRef}
        autoPlay 
        playsInline 
        data-testid={`remote-video-${name}`}
      />
      <span className="video-label">{name}</span>
    </div>
  );
}

export default App;
