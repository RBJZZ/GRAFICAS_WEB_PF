const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const mysql = require('mysql2/promise'); 

const app = express();
const server = http.createServer(app);


app.use(express.json()); 


app.use(express.static(path.join(__dirname, '..')));
const io = new Server(server, {
    cors: { origin: "*" } 
});

const dbPool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: 'SuperPassword123!',
    database: 'pixelfrenzy',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});


dbPool.query(`
    CREATE TABLE IF NOT EXISTS Rankings (
        Id INT AUTO_INCREMENT PRIMARY KEY,
        PlayerName VARCHAR(50),
        Score INT,
        GameMode VARCHAR(50),
        DatePlayed TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
`).then(() => {
    console.log("✅ Base de datos MySQL conectada y tabla Rankings lista.");
}).catch(err => console.error("❌ Error de Base de Datos:", err));


// GET: Obtener el Top 10 de Rankings 
app.get('/api/rankings', async (req, res) => {
    try {
        const { mode } = req.query; 
        let query = 'SELECT PlayerName, Score, GameMode FROM Rankings';
        let params = [];
        
        if (mode) {
            query += ' WHERE GameMode = ?';
            params.push(mode);
        }
        query += ' ORDER BY Score DESC LIMIT 10';
        
        const [rows] = await dbPool.query(query, params);
        res.json(rows);
    } catch (err) {
        res.status(500).send(err.message);
    }
});

// POST: Guardar un nuevo puntaje
app.post('/api/rankings', async (req, res) => {
    try {
        const { playerName, score, gameMode } = req.body;
        await dbPool.query(
            'INSERT INTO Rankings (PlayerName, Score, GameMode) VALUES (?, ?, ?)',
            [playerName || 'Anónimo', score, gameMode || 'SUPERVIVENCIA']
        );
        res.status(200).send("Puntaje guardado exitosamente");
    } catch (err) {
        res.status(500).send(err.message);
    }
});

// --- Estructuras para el Matchmaking ---
let rooms = {}; 
let socketRoomMap = {}; 
let roomCounter = 1; 

io.on('connection', (socket) => {
    console.log('Un jugador se ha conectado:', socket.id);

    socket.on('joinGame', (color) => {
        let roomId = null;

        for (const id in rooms) {
            if (Object.keys(rooms[id].players).length === 1) {
                roomId = id;
                break;
            }
        }

        if (!roomId) {
            roomId = 'sala_' + roomCounter++;
            rooms[roomId] = { players: {} };
        }

        socket.join(roomId);
        socketRoomMap[socket.id] = roomId; 
        rooms[roomId].players[socket.id] = { x: 0, z: 0, color: color };

        console.log(`Jugador ${socket.id} se unió a la ${roomId}`);

        socket.emit('currentPlayers', rooms[roomId].players);
        socket.to(roomId).emit('newPlayer', { id: socket.id, playerInfo: rooms[roomId].players[socket.id] });
    });

    socket.on('move', (movementData) => {
        const roomId = socketRoomMap[socket.id];
        if (roomId && rooms[roomId].players[socket.id]) {
            rooms[roomId].players[socket.id].x = movementData.x;
            rooms[roomId].players[socket.id].z = movementData.z;
            socket.to(roomId).emit('playerMoved', { id: socket.id, x: movementData.x, z: movementData.z });
        }
    });
    
    socket.on('sabotageTriggered', (data) => {
        const roomId = socketRoomMap[socket.id];
        if (roomId) socket.to(roomId).emit('receiveSabotage', data);
    });

    socket.on('itemCollected', (data) => {
        const roomId = socketRoomMap[socket.id];
        if (roomId) socket.to(roomId).emit('itemCollected', data);
    });

    socket.on('playerDied', () => {
        const roomId = socketRoomMap[socket.id];
        if (roomId) socket.to(roomId).emit('opponentDied');
    });

    socket.on('playerWon', () => {
        const roomId = socketRoomMap[socket.id];
        if (roomId) socket.to(roomId).emit('opponentWon');
    });

    socket.on('disconnect', () => {
        console.log('Jugador desconectado:', socket.id);
        const roomId = socketRoomMap[socket.id];
        
        if (roomId) {
            delete rooms[roomId].players[socket.id];
            io.to(roomId).emit('playerDisconnected', socket.id);
            if (Object.keys(rooms[roomId].players).length === 0) {
                delete rooms[roomId];
                console.log(`La ${roomId} fue eliminada por inactividad.`);
            }
            delete socketRoomMap[socket.id];
        }
    });
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`Servidor y Web API corriendo en http://localhost:${PORT}`);
});