// StudySync - Minimal Study Chat App
// Vanilla JS with WebRTC for video calls

const API_URL = window.location.origin;
let ws = null;
let currentRoom = null;
let currentUser = null;
let localStream = null;
let screenStream = null;
let peerConnections = {};
let isInCall = false;
let isMicMuted = false;
let isVideoOff = false;
let isScreenSharing = false;

// ICE servers for WebRTC
const iceServers = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ]
};

// DOM Elements
const landingPage = document.getElementById('landing-page');
const chatRoomPage = document.getElementById('chat-room-page');
const userNameInput = document.getElementById('user-name-input');
const createRoomBtn = document.getElementById('create-room-btn');
const joinForm = document.getElementById('join-form');
const roomCodeInput = document.getElementById('room-code-input');
const roomCodeDisplay = document.getElementById('room-code-display');
const copyCodeBtn = document.getElementById('copy-code-btn');
const participantList = document.getElementById('participant-list');
const chatMessages = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const fileInput = document.getElementById('file-input');
const fileShareBtn = document.getElementById('file-share-btn');
const startCallBtn = document.getElementById('start-call-btn');
const leaveRoomBtn = document.getElementById('leave-room-btn');
const videoGrid = document.getElementById('video-grid');
const callControls = document.getElementById('call-controls');
const localVideo = document.getElementById('local-video');
const remoteVideos = document.getElementById('remote-videos');
const toggleMicBtn = document.getElementById('toggle-mic-btn');
const toggleVideoBtn = document.getElementById('toggle-video-btn');
const shareScreenBtn = document.getElementById('share-screen-btn');
const endCallBtn = document.getElementById('end-call-btn');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  
  // Check URL for room code
  const urlParams = new URLSearchParams(window.location.search);
  const roomCode = urlParams.get('room');
  if (roomCode) {
    roomCodeInput.value = roomCode.toUpperCase();
  }
});

function setupEventListeners() {
  // Landing page
  createRoomBtn.addEventListener('click', createRoom);
  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    joinRoom();
  });
  
  // Chat room
  copyCodeBtn.addEventListener('click', copyRoomCode);
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendMessage();
  });
  fileShareBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', handleFileSelect);
  startCallBtn.addEventListener('click', startVideoCall);
  leaveRoomBtn.addEventListener('click', leaveRoom);
  
  // Call controls
  toggleMicBtn.addEventListener('click', toggleMic);
  toggleVideoBtn.addEventListener('click', toggleVideo);
  shareScreenBtn.addEventListener('click', toggleScreenShare);
  endCallBtn.addEventListener('click', endCall);
}

// Toast notifications
function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <i class="ph ${type === 'success' ? 'ph-check-circle' : 'ph-warning-circle'}"></i>
    <span>${message}</span>
  `;
  container.appendChild(toast);
  
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Room Management
async function createRoom() {
  const userName = userNameInput.value.trim();
  if (!userName) {
    showToast('Please enter your name', 'error');
    userNameInput.focus();
    return;
  }
  
  try {
    const response = await fetch(`${API_URL}/api/rooms/create`, {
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
}

async function joinRoom() {
  const userName = userNameInput.value.trim();
  const roomCode = roomCodeInput.value.trim().toUpperCase();
  
  if (!userName) {
    showToast('Please enter your name', 'error');
    userNameInput.focus();
    return;
  }
  
  if (!roomCode) {
    showToast('Please enter a room code', 'error');
    roomCodeInput.focus();
    return;
  }
  
  try {
    const response = await fetch(`${API_URL}/api/rooms/${roomCode}/exists`);
    const data = await response.json();
    
    if (data.exists) {
      connectToRoom(roomCode, userName);
    } else {
      showToast('Room not found', 'error');
    }
  } catch (error) {
    console.error('Error joining room:', error);
    showToast('Failed to join room', 'error');
  }
}

function connectToRoom(roomCode, userName) {
  currentRoom = roomCode;
  currentUser = userName;
  
  // Update URL
  window.history.pushState({}, '', `?room=${roomCode}`);
  
  // Connect WebSocket
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${window.location.host}/api/ws/${roomCode}/${userName}`;
  
  ws = new WebSocket(wsUrl);
  
  ws.onopen = () => {
    console.log('WebSocket connected');
    showChatRoom();
  };
  
  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    handleWebSocketMessage(data);
  };
  
  ws.onclose = (event) => {
    console.log('WebSocket closed:', event.code, event.reason);
    if (event.code === 4004) {
      showToast('Room not found or deleted', 'error');
      showLandingPage();
    }
  };
  
  ws.onerror = (error) => {
    console.error('WebSocket error:', error);
    showToast('Connection error', 'error');
  };
}

function showChatRoom() {
  landingPage.classList.add('hidden');
  chatRoomPage.classList.remove('hidden');
  roomCodeDisplay.textContent = currentRoom;
  chatInput.focus();
}

function showLandingPage() {
  chatRoomPage.classList.add('hidden');
  landingPage.classList.remove('hidden');
  window.history.pushState({}, '', window.location.pathname);
  
  // Reset state
  currentRoom = null;
  currentUser = null;
  chatMessages.innerHTML = '';
  participantList.innerHTML = '';
  
  // Clean up WebRTC
  endCall();
}

function leaveRoom() {
  if (ws) {
    ws.close();
    ws = null;
  }
  showLandingPage();
}

function copyRoomCode() {
  navigator.clipboard.writeText(currentRoom).then(() => {
    showToast('Room code copied!');
  });
}

// WebSocket Message Handling
function handleWebSocketMessage(data) {
  switch (data.type) {
    case 'user_joined':
      updateParticipants(data.participants);
      addSystemMessage(`${data.user} joined the room`);
      break;
      
    case 'user_left':
      updateParticipants(data.participants);
      addSystemMessage(`${data.user} left the room`);
      // Clean up peer connection
      if (peerConnections[data.user]) {
        peerConnections[data.user].close();
        delete peerConnections[data.user];
        removeRemoteVideo(data.user);
      }
      break;
      
    case 'chat_history':
      data.messages.forEach(msg => addChatMessage(msg, false));
      break;
      
    case 'chat_message':
      addChatMessage(data);
      break;
      
    case 'call_start':
      if (isInCall) {
        // Someone joined the call, create offer for them
        createPeerConnection(data.user, true);
      }
      break;
      
    case 'call_end':
      if (peerConnections[data.user]) {
        peerConnections[data.user].close();
        delete peerConnections[data.user];
        removeRemoteVideo(data.user);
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
  }
}

function updateParticipants(participants) {
  participantList.innerHTML = participants.map(name => `
    <li class="${name === currentUser ? 'is-you' : ''}">${name}</li>
  `).join('');
}

function addSystemMessage(text) {
  const div = document.createElement('div');
  div.className = 'system-message';
  div.textContent = text;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function addChatMessage(msg, animate = true) {
  const isSelf = msg.user === currentUser;
  const time = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  
  const div = document.createElement('div');
  div.className = `message ${isSelf ? 'self' : 'other'}`;
  if (!animate) div.style.animation = 'none';
  
  let fileHtml = '';
  if (msg.file) {
    const isImage = msg.file.filename.match(/\.(jpg|jpeg|png|gif|webp)$/i);
    if (isImage) {
      fileHtml = `
        <div class="message-file">
          <img src="${msg.file.url}" alt="${msg.file.filename}">
        </div>
      `;
    } else {
      fileHtml = `
        <div class="message-file">
          <a href="${msg.file.url}" download="${msg.file.filename}">
            <i class="ph ph-file"></i>
            ${msg.file.filename}
          </a>
        </div>
      `;
    }
  }
  
  div.innerHTML = `
    <div class="message-header">
      <span class="message-sender">${isSelf ? 'You' : msg.user}</span>
      <span class="message-time">${time}</span>
    </div>
    ${msg.content ? `<div class="message-content">${escapeHtml(msg.content)}</div>` : ''}
    ${fileHtml}
  `;
  
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Chat Messaging
function sendMessage() {
  const content = chatInput.value.trim();
  if (!content || !ws) return;
  
  ws.send(JSON.stringify({
    type: 'chat_message',
    content: content
  }));
  
  chatInput.value = '';
}

async function handleFileSelect(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  // Max 10MB
  if (file.size > 10 * 1024 * 1024) {
    showToast('File too large (max 10MB)', 'error');
    return;
  }
  
  const formData = new FormData();
  formData.append('file', file);
  formData.append('room_code', currentRoom);
  
  try {
    const response = await fetch(`${API_URL}/api/upload`, {
      method: 'POST',
      body: formData
    });
    
    const data = await response.json();
    
    if (data.url) {
      ws.send(JSON.stringify({
        type: 'chat_message',
        content: '',
        file: {
          filename: data.filename,
          url: data.url
        }
      }));
    }
  } catch (error) {
    console.error('Error uploading file:', error);
    showToast('Failed to upload file', 'error');
  }
  
  fileInput.value = '';
}

// Video Call Functions
async function startVideoCall() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true
    });
    
    localVideo.srcObject = localStream;
    videoGrid.classList.remove('hidden');
    callControls.classList.remove('hidden');
    isInCall = true;
    
    // Notify others
    ws.send(JSON.stringify({ type: 'call_start' }));
    
    // Create peer connections for existing participants
    const participants = Array.from(participantList.children).map(li => 
      li.textContent.replace('(you)', '').trim()
    ).filter(name => name !== currentUser);
    
    participants.forEach(participant => {
      createPeerConnection(participant, true);
    });
    
    startCallBtn.innerHTML = '<i class="ph ph-video-camera-slash"></i> In Call';
    startCallBtn.disabled = true;
    
  } catch (error) {
    console.error('Error starting call:', error);
    showToast('Could not access camera/microphone', 'error');
  }
}

function createPeerConnection(userName, createOffer = false) {
  if (peerConnections[userName]) {
    peerConnections[userName].close();
  }
  
  const pc = new RTCPeerConnection(iceServers);
  peerConnections[userName] = pc;
  
  // Add local tracks
  if (localStream) {
    localStream.getTracks().forEach(track => {
      pc.addTrack(track, localStream);
    });
  }
  
  // Add screen share track if active
  if (screenStream) {
    screenStream.getTracks().forEach(track => {
      pc.addTrack(track, screenStream);
    });
  }
  
  // Handle ICE candidates
  pc.onicecandidate = (event) => {
    if (event.candidate) {
      ws.send(JSON.stringify({
        type: 'webrtc_ice_candidate',
        target: userName,
        candidate: event.candidate
      }));
    }
  };
  
  // Handle remote tracks
  pc.ontrack = (event) => {
    addRemoteVideo(userName, event.streams[0]);
  };
  
  // Create offer if initiator
  if (createOffer) {
    pc.createOffer()
      .then(offer => pc.setLocalDescription(offer))
      .then(() => {
        ws.send(JSON.stringify({
          type: 'webrtc_offer',
          target: userName,
          offer: pc.localDescription
        }));
      });
  }
  
  return pc;
}

async function handleOffer(data) {
  if (!isInCall) {
    // Auto-join call if not in it
    await startVideoCall();
  }
  
  const pc = createPeerConnection(data.from, false);
  
  await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  
  ws.send(JSON.stringify({
    type: 'webrtc_answer',
    target: data.from,
    answer: pc.localDescription
  }));
}

async function handleAnswer(data) {
  const pc = peerConnections[data.from];
  if (pc) {
    await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
  }
}

async function handleIceCandidate(data) {
  const pc = peerConnections[data.from];
  if (pc) {
    await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
  }
}

function addRemoteVideo(userName, stream) {
  let container = document.getElementById(`video-${userName}`);
  
  if (!container) {
    container = document.createElement('div');
    container.id = `video-${userName}`;
    container.className = 'video-container';
    container.innerHTML = `
      <video autoplay playsinline data-testid="remote-video-${userName}"></video>
      <span class="video-label">${userName}</span>
    `;
    remoteVideos.appendChild(container);
  }
  
  const video = container.querySelector('video');
  video.srcObject = stream;
}

function removeRemoteVideo(userName) {
  const container = document.getElementById(`video-${userName}`);
  if (container) {
    container.remove();
  }
}

function toggleMic() {
  if (!localStream) return;
  
  const audioTrack = localStream.getAudioTracks()[0];
  if (audioTrack) {
    audioTrack.enabled = !audioTrack.enabled;
    isMicMuted = !audioTrack.enabled;
    toggleMicBtn.classList.toggle('muted', isMicMuted);
    toggleMicBtn.innerHTML = `<i class="ph ${isMicMuted ? 'ph-microphone-slash' : 'ph-microphone'}"></i>`;
  }
}

function toggleVideo() {
  if (!localStream) return;
  
  const videoTrack = localStream.getVideoTracks()[0];
  if (videoTrack) {
    videoTrack.enabled = !videoTrack.enabled;
    isVideoOff = !videoTrack.enabled;
    toggleVideoBtn.classList.toggle('muted', isVideoOff);
    toggleVideoBtn.innerHTML = `<i class="ph ${isVideoOff ? 'ph-video-camera-slash' : 'ph-video-camera'}"></i>`;
  }
}

async function toggleScreenShare() {
  if (!isInCall) return;
  
  if (isScreenSharing) {
    // Stop screen sharing
    if (screenStream) {
      screenStream.getTracks().forEach(track => track.stop());
      screenStream = null;
    }
    isScreenSharing = false;
    shareScreenBtn.classList.remove('active');
    ws.send(JSON.stringify({ type: 'screen_share_stop' }));
    
    // Replace screen tracks with camera
    Object.values(peerConnections).forEach(pc => {
      const senders = pc.getSenders();
      const videoSender = senders.find(s => s.track?.kind === 'video');
      if (videoSender && localStream) {
        videoSender.replaceTrack(localStream.getVideoTracks()[0]);
      }
    });
  } else {
    // Start screen sharing
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      });
      
      isScreenSharing = true;
      shareScreenBtn.classList.add('active');
      ws.send(JSON.stringify({ type: 'screen_share_start' }));
      
      // Replace camera tracks with screen
      const screenTrack = screenStream.getVideoTracks()[0];
      Object.values(peerConnections).forEach(pc => {
        const senders = pc.getSenders();
        const videoSender = senders.find(s => s.track?.kind === 'video');
        if (videoSender) {
          videoSender.replaceTrack(screenTrack);
        }
      });
      
      // Update local video
      localVideo.srcObject = screenStream;
      
      // Handle screen share stop
      screenTrack.onended = () => {
        toggleScreenShare();
      };
      
    } catch (error) {
      console.error('Error sharing screen:', error);
      showToast('Could not share screen', 'error');
    }
  }
}

function endCall() {
  // Stop all streams
  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }
  
  if (screenStream) {
    screenStream.getTracks().forEach(track => track.stop());
    screenStream = null;
  }
  
  // Close all peer connections
  Object.values(peerConnections).forEach(pc => pc.close());
  peerConnections = {};
  
  // Clean up UI
  videoGrid.classList.add('hidden');
  callControls.classList.add('hidden');
  remoteVideos.innerHTML = '';
  localVideo.srcObject = null;
  
  // Reset state
  isInCall = false;
  isMicMuted = false;
  isVideoOff = false;
  isScreenSharing = false;
  
  // Reset buttons
  startCallBtn.innerHTML = '<i class="ph ph-video-camera"></i> Start Video Call';
  startCallBtn.disabled = false;
  toggleMicBtn.classList.remove('muted');
  toggleVideoBtn.classList.remove('muted');
  shareScreenBtn.classList.remove('active');
  
  // Notify others
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'call_end' }));
  }
}
