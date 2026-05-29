const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');

const app = express();


app.use(cors()); 
app.use(express.json());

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
    console.log("Conexión de base de datos establecida.");
}).catch(err => console.error("❌ Error de Base de Datos:", err));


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


const PORT = 4000;
app.listen(PORT, () => {
    console.log(`🚀 API Externa corriendo en http://localhost:${PORT}`);
});