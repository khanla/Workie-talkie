const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

// rooms: { roomId: { users: Map<socketId, { name, socketId }> } }
const rooms = new Map();

function getOrCreateRoom(roomId) {
  if (!rooms.has(roomId)) rooms.set(roomId, { users: new Map() });
  return rooms.get(roomId);
}

function getRoomUsers(roomId) {
  const room = rooms.get(roomId);
  if (!room) return [];
  return Array.from(room.users.values());
}

io.on("connection", (socket) => {
  console.log("connected:", socket.id);
  let currentRoom = null;
  let currentName = null;

  // Join a room
  socket.on("join", ({ roomId, name }) => {
    currentRoom = roomId;
    currentName = name || "User";

    const room = getOrCreateRoom(roomId);

    // Get existing users before adding self
    const existingUsers = getRoomUsers(roomId);

    room.users.set(socket.id, { name: currentName, socketId: socket.id });
    socket.join(roomId);

    // Tell the new user about existing peers so they initiate offers
    socket.emit("room-joined", {
      roomId,
      users: existingUsers,
      myId: socket.id,
    });

    // Tell existing users about the new peer
    socket.to(roomId).emit("user-joined", {
      socketId: socket.id,
      name: currentName,
    });

    // Broadcast updated user list
    io.to(roomId).emit("user-list", getRoomUsers(roomId));

    console.log(`${currentName} joined room ${roomId}`);
  });

  // WebRTC Signaling
  socket.on("offer", ({ to, offer }) => {
    io.to(to).emit("offer", { from: socket.id, offer });
  });

  socket.on("answer", ({ to, answer }) => {
    io.to(to).emit("answer", { from: socket.id, answer });
  });

  socket.on("ice-candidate", ({ to, candidate }) => {
    io.to(to).emit("ice-candidate", { from: socket.id, candidate });
  });

  // PTT events - broadcast to room
  socket.on("ptt-start", () => {
    socket.to(currentRoom).emit("ptt-start", {
      socketId: socket.id,
      name: currentName,
    });
  });

  socket.on("ptt-stop", () => {
    socket.to(currentRoom).emit("ptt-stop", {
      socketId: socket.id,
      name: currentName,
    });
  });

  // Disconnect
  socket.on("disconnect", () => {
    if (currentRoom && rooms.has(currentRoom)) {
      const room = rooms.get(currentRoom);
      room.users.delete(socket.id);
      if (room.users.size === 0) rooms.delete(currentRoom);
      else io.to(currentRoom).emit("user-list", getRoomUsers(currentRoom));
    }
    io.to(currentRoom).emit("user-left", { socketId: socket.id, name: currentName });
    console.log("disconnected:", socket.id);
  });
});

app.get("/", (req, res) => res.send("Walkie Talkie Server Running"));

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`Server on port ${PORT}`));
