import * as THREE from 'three';
import { createPlayerModel } from './Player.js'; // We will create this

export class NetworkManager {
    constructor() {
        this.socket = null;
        if (typeof io !== 'undefined') {
            this.socket = io('http://localhost:3000');
        } else {
            console.warn("Socket.io not found. Multiplayer disabled.");
        }
        this.remotePlayers = {};
        this.scene = null;
        
        // Throttling properties
        this.lastMoveEmitTime = 0;
        this.emitInterval = 50; // ms between position updates
    }

    init(scene) {
        this.scene = scene;
        if (!this.socket) return;

        this.socket.on('currentPlayers', (players) => {
            Object.keys(players).forEach(id => {
                if (id === this.socket.id) return;
                this.addOtherPlayer(id, players[id]);
            });
        });

        this.socket.on('newPlayer', (data) => {
            this.addOtherPlayer(data.id, data.playerInfo);
        });

        this.socket.on('playerMoved', (data) => {
            if (this.remotePlayers[data.id]) {
                this.remotePlayers[data.id].userData.targetPosition = new THREE.Vector3(data.x, 0, data.z);
            }
        });

        this.socket.on('playerDisconnected', (id) => {
            if (this.remotePlayers[id]) {
                if (this.scene) this.scene.remove(this.remotePlayers[id]);
                delete this.remotePlayers[id];
            }
        });
    }

    joinGame(color) {
        if (this.socket) {
            this.socket.emit('joinGame', color);
        }
    }

    emitMove(x, z, force = false) {
        if (!this.socket) return;
        
        const now = Date.now();
        if (force || now - this.lastMoveEmitTime > this.emitInterval) {
            this.socket.emit('move', { x, z });
            this.lastMoveEmitTime = now;
        }
    }

    addOtherPlayer(id, info) {
        if (!this.scene) return;
        const otherPlayer = createPlayerModel(info.color);
        otherPlayer.position.set(info.x, 0, info.z);
        otherPlayer.userData.targetPosition = new THREE.Vector3(info.x, 0, info.z);
        this.scene.add(otherPlayer);
        this.remotePlayers[id] = otherPlayer;
    }

    updateRemotePlayers(time) {
        for (const id in this.remotePlayers) {
            const rp = this.remotePlayers[id];
            if (rp.userData.targetPosition) {
                const dx = rp.userData.targetPosition.x - rp.position.x;
                const dz = rp.userData.targetPosition.z - rp.position.z;
                if (Math.abs(dx) > 0.01 || Math.abs(dz) > 0.01) {
                    rp.rotation.y = Math.atan2(dx, dz);
                }
                rp.position.lerp(rp.userData.targetPosition, 0.2); // Faster lerp for 50ms interval
                rp.position.y = rp.position.distanceTo(rp.userData.targetPosition) > 0.05
                    ? Math.abs(Math.sin(time * 10)) * 0.5
                    : 0;
            }
        }
    }

    getRemotePlayerCount() {
        return Object.keys(this.remotePlayers).length;
    }
    
    reset() {
        for (const id in this.remotePlayers) {
            if (this.scene) this.scene.remove(this.remotePlayers[id]);
        }
        this.remotePlayers = {};
    }
}

export const networkManager = new NetworkManager();
