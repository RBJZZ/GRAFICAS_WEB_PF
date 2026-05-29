import * as THREE from 'three';
import { assetManager } from './modules/AssetManager.js';
import { audioManager } from './modules/AudioManager.js';
import { networkManager } from './modules/Network.js';
import { Player } from './modules/Player.js';
import { WorldGenerator } from './modules/WorldGenerator.js';
window.audioManager = audioManager;
let scene, camera, renderer;
let myPlayer;
let worldGen;
let clock = new THREE.Clock();
let gameInitialized = false;
let gameOver = false;

const keys = { w: false, a: false, s: false, d: false, shift: false };
let _keydownHandler = null, _keyupHandler = null, _resizeHandler = null;

let currentStage = 'NEON CITY';
let currentMode = 'SUPERVIVENCIA';
let currentDifficulty = 'NORMAL';
const COINS_TO_WIN = 20;

let activeParticles = [];
let cameraShake = 0;
let nearMissCooldown = 0;
let cameraZ = 5;

// Variables de Sabotaje
let activeSabotage = null;
let sabotageTimer = 0;
let originalAvatarId = '#FF4500';
let iceCubeMesh = null;

let assetsLoaded = false;
assetManager.preloadAllAssets().then(() => {
    assetsLoaded = true;
    audioManager.playBGM('./assets/sound/new/PixelFrenzy.ogg');
});

function spawnParticles(position, color, count = 8, speed = 4) {
    if (!scene) return;
    for (let i = 0; i < count; i++) {
        const p = new THREE.Mesh(
            new THREE.SphereGeometry(0.1, 4, 4),
            new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1, transparent: true })
        );
        p.position.copy(position);
        scene.add(p);
        const angle = (i / count) * Math.PI * 2;
        activeParticles.push({
            mesh: p,
            vx: Math.cos(angle) * speed * (0.5 + Math.random() * 0.5),
            vy: speed * (0.4 + Math.random() * 0.6),
            vz: Math.sin(angle) * speed * (0.5 + Math.random() * 0.5),
            life: 0.6
        });
    }
}

function triggerGameOver(fromOpponent = false) {
    if (gameOver) return;
    gameOver = true;
    
    if (currentMode === 'SUPERVIVENCIA') {
        window.saveScore(myPlayer.score, currentMode);
    } else if (currentMode === 'FIEBRE DE PUNTOS') {
        window.saveScore(myPlayer.coinScore * 100, currentMode);
    }

    if (!fromOpponent && networkManager.socket) {
        networkManager.socket.emit('playerDied');
    }

    document.getElementById('health-container').style.display = 'none';
    if (window.audioManager && window.audioManager.stopBGM) window.audioManager.stopBGM();
    
    const flash = document.createElement('div');
    flash.style.cssText = 'position:fixed;inset:0;background:#ff0000;opacity:0.8;z-index:50;pointer-events:none;transition:opacity 0.5s';
    document.body.appendChild(flash);
    requestAnimationFrame(() => { flash.style.opacity = '0'; });

    setTimeout(() => {
        if (flash.parentNode) flash.parentNode.removeChild(flash);

        const gameoverSub = document.querySelector('.gameover-sub');
        if (gameoverSub) {
            if (currentMode === 'FIEBRE DE PUNTOS') {
                gameoverSub.innerHTML = `MONEDAS RECOLECTADAS: <span id="gameover-score">${myPlayer.coinScore}</span>/20`;
            } else {
                gameoverSub.innerHTML = `DISTANCIA: <span id="gameover-score">${myPlayer.score}</span> filas`;
            }
        }
        
        const goTitle = document.querySelector('.gameover-title');
        if (goTitle) {
            goTitle.innerHTML = fromOpponent 
                ? "EL RIVAL<br><span class='gameover-highlight'>GANÓ</span>" 
                : "GAME<br><span class='gameover-highlight'>OVER</span>";
        }
        
        document.querySelectorAll('.screen').forEach(s => { s.classList.remove('active'); s.classList.add('hidden'); });
        const goScreen = document.getElementById('gameover-screen');
        if (goScreen) { goScreen.classList.remove('hidden'); goScreen.classList.add('active'); }
    }, 600);
}

function triggerWin(fromOpponentDeath = false) {
    if (gameOver) return;
    gameOver = true;
    window.isGameRunning = false;
    
    if (currentMode === 'FIEBRE DE PUNTOS') {
        window.saveScore(myPlayer.coinScore * 100, currentMode);
    } else if (currentMode === 'SUPERVIVENCIA') {
        window.saveScore(myPlayer.score, currentMode); // ← esto faltaba
    }

    if (!fromOpponentDeath && networkManager.socket) {
        networkManager.socket.emit('playerWon');
    }

    const winSub = document.querySelector('.win-sub');
    if (winSub) {
        if (currentMode === 'FIEBRE DE PUNTOS') {
            winSub.innerHTML = `MONEDAS RECOLECTADAS: <span id="win-coins">${myPlayer.coinScore}</span>/20`;
        } else {
            winSub.innerHTML = `DISTANCIA RECORRIDA: <span id="win-coins">${myPlayer.score}</span> filas`;
        }
    }

    const winTitle = document.querySelector('.win-title');
    if (winTitle) {
        winTitle.innerText = fromOpponentDeath ? "¡EL RIVAL MURIÓ!" : "¡GANASTE!";
    }

    document.querySelectorAll('.screen').forEach(s => { s.classList.remove('active'); s.classList.add('hidden'); });
    const winScreen = document.getElementById('win-screen');
    if (winScreen) { winScreen.classList.remove('hidden'); winScreen.classList.add('active'); }
}

function checkCollisions(delta) {
    if (!myPlayer || gameOver) return;
    const px = myPlayer.mesh.position.x;
    const pz = myPlayer.mesh.position.z;

    const playerBox = new THREE.Box3(
        new THREE.Vector3(px - 0.5, -1, pz - 0.5),
        new THREE.Vector3(px + 0.5,  2, pz + 0.5)
    );
    
    for (const carData of worldGen.activeCars) {
        if (carData.radius !== undefined) {
            const dx = px - carData.mesh.position.x;
            const dz = pz - carData.mesh.position.z;
            if ((dx * dx + dz * dz) < Math.pow(carData.radius * 0.78 + 0.45, 2)) {
                triggerGameOver(); return;
            }
        } else {
            carData.mesh.updateWorldMatrix(true, true);
            const carBox = new THREE.Box3().setFromObject(carData.mesh);
            if (playerBox.intersectsBox(carBox)) {
                triggerGameOver(); return;
            }
        }
    }

    if (currentStage === 'VOXEL FOREST') {
        const rowZ = Math.round(pz / 2) * 2;
        const isWaterRow = (worldGen.worldLayout.get(rowZ) ?? 'grass') === 'water';
        const inWaterZone = isWaterRow && Math.abs(pz - rowZ) < 0.75;

        if (inWaterZone && !myPlayer.onLog) {
            const waterDamageRate = currentDifficulty === 'HARDCORE' ? 50 : 30;
            myPlayer.health -= delta * waterDamageRate;
            document.getElementById('health-bar').style.width = Math.max(0, myPlayer.health) + '%';
            myPlayer.mesh.traverse(c => {
                if (c.isMesh && c.material) {
                    if (!activeSabotage) {
                        c.material.emissive = new THREE.Color(0x1a6fa0);
                        c.material.emissiveIntensity = Math.abs(Math.sin(Date.now() * 0.005)) * 0.6 + 0.2;
                    }
                }
            });
            
            if (myPlayer.health <= 0) {
                spawnParticles(myPlayer.mesh.position.clone(), 0x1a6fa0, 14, 5);
                audioManager.playSound(180, 'sine', 0.6, 0.12);
                triggerGameOver();
            }
        } else {
            if (myPlayer.health < 100 && myPlayer.health > 0) {
                myPlayer.mesh.traverse(c => {
                    if (c.isMesh && c.material && c.material.emissiveIntensity > 0 && !activeSabotage) { 
                        c.material.emissiveIntensity = 0; 
                    }
                });
            }
        }
    }
}

window.returnToMenu = function() {
    gameOver = false;
    gameInitialized = false;
    window.isGameRunning = false;
    Object.keys(keys).forEach(k => keys[k] = false);
    if (_keydownHandler) { window.removeEventListener('keydown', _keydownHandler); _keydownHandler = null; }
    if (_keyupHandler)   { window.removeEventListener('keyup',   _keyupHandler);   _keyupHandler   = null; }
    if (_resizeHandler)  { window.removeEventListener('resize',  _resizeHandler);  _resizeHandler  = null; }
    
    if (myPlayer) myPlayer.destroy(scene);
    myPlayer = null;
    
    if (worldGen) worldGen.reset();
    networkManager.reset();

    for (const p of activeParticles) { if (scene) scene.remove(p.mesh); }
    activeParticles = [];
    cameraShake = 0;
    nearMissCooldown = 0;
    activeSabotage = null;
    sabotageTimer = 0;

    const vigEl = document.getElementById('pressure-vignette');
    if (vigEl && vigEl.parentNode) vigEl.parentNode.removeChild(vigEl);

    const sabotageAlert = document.getElementById('sabotage-alert');
    if (sabotageAlert && sabotageAlert.parentNode) sabotageAlert.parentNode.removeChild(sabotageAlert);

    const modeIndicator = document.getElementById('game-mode-indicator');
    if (modeIndicator && modeIndicator.parentNode) modeIndicator.parentNode.removeChild(modeIndicator);

    if (iceCubeMesh && iceCubeMesh.parent) iceCubeMesh.parent.remove(iceCubeMesh);
    iceCubeMesh = null;

    if (renderer) {
        const canvas = renderer.domElement;
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
        renderer.dispose();
    }
    scene = null; camera = null; renderer = null;

    window.showScreen('menu-screen');
    audioManager.playBGM('./assets/sound/new/PixelFrenzy.ogg');
};

window.initMultiplayerGame = function() {
    if (!assetsLoaded) {
        setTimeout(window.initMultiplayerGame, 500);
        return;
    }

    if (gameInitialized) return;
    gameInitialized = true;
    gameOver = false;
    cameraZ = 5;

    const container = document.getElementById('threejs-container');
    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 14, 14);

    renderer = new THREE.WebGLRenderer({ antialias: false });
    window.gameRenderer = renderer;
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 0.4));

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight.position.set(20, 30, 10);
    dirLight.castShadow = true;
    dirLight.shadow.camera.left = -40;
    dirLight.shadow.camera.right = 40;
    dirLight.shadow.camera.top = 40;
    dirLight.shadow.camera.bottom = -40;
    dirLight.shadow.bias = -0.001;
    scene.add(dirLight);

    const stageDisplay = document.getElementById('stage-display');
    currentStage = stageDisplay ? stageDisplay.innerText : 'NEON CITY';
    
    worldGen = new WorldGenerator(scene);
    worldGen.precomputeWorldLayout(currentStage);
    
    const modeDisplay = document.getElementById('mode-display');
    currentMode = modeDisplay ? modeDisplay.innerText : 'SUPERVIVENCIA';
    const diffDisplay = document.getElementById('difficulty-display');
    currentDifficulty = diffDisplay ? diffDisplay.innerText : 'NORMAL';
    
    const scoreEl = document.getElementById('score-display');
    if (scoreEl) scoreEl.innerText = currentMode === 'FIEBRE DE PUNTOS' ? `0/${COINS_TO_WIN}` : '0';

    const modeIndicator = document.getElementById('hud-mode-display');
    if (modeIndicator) {
        modeIndicator.innerText = `MODO: ${currentMode}`;
    }

    let sabotageAlert = document.getElementById('sabotage-alert');
    if (!sabotageAlert) {
        sabotageAlert = document.createElement('div');
        sabotageAlert.id = 'sabotage-alert';
        sabotageAlert.style.cssText = 'position: absolute; top: 20%; left: 50%; transform: translateX(-50%); font-family: "Press Start 2P", cursive; font-size: 1.2rem; text-shadow: 3px 3px 0px #000; z-index: 20; text-align: center; pointer-events: none; display: none;';
        document.getElementById('game-screen').appendChild(sabotageAlert);
    }

    const skyColors = { 'NEON CITY': 0x0a0a1a, 'VOXEL FOREST': 0x87CEEB, 'GLACIAR': 0xb0c4de };
    scene.background = new THREE.Color(skyColors[currentStage] || 0x0a0a1a);
    scene.fog = null;

    if (!window.snowSystem) {
        const snowGeo = new THREE.BufferGeometry();
        const snowCount = 1500;
        const snowPos = new Float32Array(snowCount * 3);
        for(let i=0; i<snowCount; i++) {
            snowPos[i*3]   = (Math.random() - 0.5) * 120;
            snowPos[i*3+1] = Math.random() * 40;
            snowPos[i*3+2] = (Math.random() - 0.5) * 120;
        }
        snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
        const snowMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.3, transparent: true, opacity: 0.8 });
        window.snowSystem = new THREE.Points(snowGeo, snowMat);
        window.snowSystem.frustumCulled = false; 
    }
    scene.add(window.snowSystem);

    if (!window.leavesSystem) {
        const leafGeo = new THREE.BufferGeometry();
        const leafCount = 800;
        const leafPos = new Float32Array(leafCount * 3);
        const leafPhases = new Float32Array(leafCount);
        for(let i=0; i<leafCount; i++) {
            leafPos[i*3]   = (Math.random() - 0.5) * 120;
            leafPos[i*3+1] = Math.random() * 40;
            leafPos[i*3+2] = (Math.random() - 0.5) * 120;
            leafPhases[i] = Math.random() * Math.PI * 2;
        }
        leafGeo.setAttribute('position', new THREE.BufferAttribute(leafPos, 3));
        leafGeo.setAttribute('phase', new THREE.BufferAttribute(leafPhases, 1));
        const leafMat = new THREE.PointsMaterial({ color: 0x88cc44, size: 0.4, transparent: true, opacity: 0.9 });
        window.leavesSystem = new THREE.Points(leafGeo, leafMat);
        window.leavesSystem.frustumCulled = false; 
    }
    scene.add(window.leavesSystem);

    if (!window.neonSystem) {
        const neonGeo = new THREE.BufferGeometry();
        const neonCount = 1000;
        const neonPos = new Float32Array(neonCount * 3);
        const neonColors = new Float32Array(neonCount * 3);
        const cCyan = new THREE.Color(0x00f0ff);
        const cMagenta = new THREE.Color(0xff00ff);
        for(let i=0; i<neonCount; i++) {
            neonPos[i*3]   = (Math.random() - 0.5) * 120;
            neonPos[i*3+1] = Math.random() * 40;
            neonPos[i*3+2] = (Math.random() - 0.5) * 120;
            const c = Math.random() > 0.5 ? cCyan : cMagenta;
            neonColors[i*3] = c.r;
            neonColors[i*3+1] = c.g;
            neonColors[i*3+2] = c.b;
        }
        neonGeo.setAttribute('position', new THREE.BufferAttribute(neonPos, 3));
        neonGeo.setAttribute('color', new THREE.BufferAttribute(neonColors, 3));
        const neonMat = new THREE.PointsMaterial({ size: 0.25, transparent: true, opacity: 0.8, vertexColors: true, blending: THREE.AdditiveBlending });
        window.neonSystem = new THREE.Points(neonGeo, neonMat);
        window.neonSystem.frustumCulled = false; 
    }
    scene.add(window.neonSystem);

    if (currentStage === 'GLACIAR') audioManager.playBGM('./assets/sound/new/Glacial2.ogg');
    else if (currentStage === 'NEON CITY') audioManager.playBGM('./assets/sound/new/NeonCity2.ogg');
    else if (currentStage === 'VOXEL FOREST') audioManager.playBGM('./assets/sound/new/VoxelForest.ogg');

    const groundColors = { 'NEON CITY': 0x141414, 'VOXEL FOREST': 0x1e6b2e, 'GLACIAR': 0xadd8e6 };
    const bgPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(8000, 8000),
        new THREE.MeshStandardMaterial({ color: groundColors[currentStage] ?? 0x141414, roughness: 1, metalness: 0 })
    );
    bgPlane.rotation.x = -Math.PI / 2;
    bgPlane.position.y = -0.55;
    scene.add(bgPlane);

    if (!document.getElementById('pressure-vignette')) {
        const vig = document.createElement('div');
        vig.id = 'pressure-vignette';
        vig.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:15;';
        document.body.appendChild(vig);
    }

    originalAvatarId = window.playerColor || '#FF4500'; 
    const activeAvatarCard = document.querySelector('.avatar-card.selected');
    if (activeAvatarCard && activeAvatarCard.hasAttribute('data-model')) {
        originalAvatarId = activeAvatarCard.getAttribute('data-model');
    }

    myPlayer = new Player(scene, originalAvatarId);
    
    const healthContainer = document.getElementById('health-container');
    if (healthContainer) healthContainer.style.display = currentStage === 'VOXEL FOREST' ? 'block' : 'none';
    const healthBar = document.getElementById('health-bar');
    if (healthBar) healthBar.style.width = '100%';

    worldGen.updateTerrain(myPlayer.mesh.position.z, currentStage, currentMode, currentDifficulty);

    if (window.snowSystem) window.snowSystem.visible = (currentStage === 'GLACIAR');
    if (window.leavesSystem) window.leavesSystem.visible = (currentStage === 'VOXEL FOREST');
    if (window.neonSystem) window.neonSystem.visible = (currentStage === 'NEON CITY');

    clock = new THREE.Clock(); 
    
    if (networkManager.socket) {
        networkManager.socket.off('currentPlayers');
        networkManager.socket.off('newPlayer');
        networkManager.socket.off('playerMoved');
        networkManager.socket.off('playerDisconnected');
    }

    networkManager.init(scene);
    networkManager.joinGame(originalAvatarId);

    if (networkManager.socket) {
        networkManager.socket.off('receiveSabotage');
        networkManager.socket.off('itemCollected');
        networkManager.socket.off('opponentDied');
        networkManager.socket.off('opponentWon');

        networkManager.socket.on('receiveSabotage', (data) => {
            activeSabotage = data.type;
            sabotageTimer = data.type === 'blind' ? 6.0 : (data.type === 'reverse' ? 5.0 : 3.0);
            
            const sabAlert = document.getElementById('sabotage-alert');
            if (sabAlert) {
                sabAlert.style.display = 'block';
                if (data.type === 'freeze') sabAlert.style.color = '#00FFFF';
                else if (data.type === 'reverse') sabAlert.style.color = '#FF00FF';
                else if (data.type === 'blind') sabAlert.style.color = '#39FF14';
            }

            if (data.type === 'freeze') {
                myPlayer.mesh.traverse(c => { 
                    if(c.material && c.isMesh) {
                        if (c.userData.origColor === undefined) c.userData.origColor = c.material.color.getHex();
                        c.material.color.setHex(0x00FFFF); 
                    }
                });
                if (!iceCubeMesh) {
                    iceCubeMesh = new THREE.Mesh(
                        new THREE.BoxGeometry(1.5, 2.5, 1.5),
                        new THREE.MeshStandardMaterial({ color: 0x88ccff, transparent: true, opacity: 0.5, roughness: 0.1, metalness: 0.2 })
                    );
                }
                myPlayer.mesh.add(iceCubeMesh);
                iceCubeMesh.position.y = 0.5;

            } else if (data.type === 'reverse') {
                myPlayer.mesh.traverse(c => { 
                    if(c.material && c.isMesh) {
                        if (c.userData.origColor === undefined) c.userData.origColor = c.material.color.getHex();
                        c.material.color.setHex(0xFF00FF); 
                    }
                });
            } else if (data.type === 'blind') {
                scene.fog = new THREE.Fog(0x39FF14, 8, 35);
            }
        });

        networkManager.socket.on('itemCollected', (data) => {
            const coin = worldGen.activeCoins.find(c => c.z === data.z && c.type === data.type);
            if (coin && !coin.collected) {
                coin.collected = true;
                if (coin.mesh.parent) coin.mesh.parent.remove(coin.mesh);
            }
        });

        networkManager.socket.on('opponentDied', () => {
            if (!gameOver) triggerWin(true); 
        });

        networkManager.socket.on('opponentWon', () => {
            if (!gameOver) triggerGameOver(true); 
        });
    }

    _keydownHandler = e => { const k = e.key.toLowerCase(); if (keys.hasOwnProperty(k)) { keys[k] = true; } };
    _keyupHandler = e => { const k = e.key.toLowerCase(); if (keys.hasOwnProperty(k)) { keys[k] = false; } };
    _resizeHandler = onWindowResize;
    window.addEventListener('keydown', _keydownHandler);
    window.addEventListener('keyup',   _keyupHandler);
    window.addEventListener('resize',  _resizeHandler);

    animate();
};

function animate() {
    requestAnimationFrame(animate);
    if (!window.isGameRunning) return;

    const delta = Math.min(clock.getDelta(), 0.05); 
    const time  = clock.getElapsedTime();
    const sprint = keys.shift ? 1.7 : 1.0;
    const baseSpeed = 5 * sprint * delta;
    let moved = false;

    worldGen.activeCars.forEach(carData => {
        carData.mesh.position.x += carData.speed * delta;
        if (carData.radius !== undefined) carData.mesh.rotation.z -= (carData.speed * delta) / carData.radius;
        if (carData.speed > 0 && carData.mesh.position.x >  50) { carData.mesh.position.x = -50; carData.mesh.updateWorldMatrix(false, false); }
        if (carData.speed < 0 && carData.mesh.position.x < -50) { carData.mesh.position.x =  50; carData.mesh.updateWorldMatrix(false, false); }
    });

    myPlayer.onLog = false;
    if (!gameOver) {
        worldGen.activeLogs.forEach(logData => {
            logData.mesh.position.x += logData.speed * delta;
            if (logData.speed > 0 && logData.mesh.position.x >  55) logData.mesh.position.x = -55;
            if (logData.speed < 0 && logData.mesh.position.x < -55) logData.mesh.position.x =  55;
            if (Math.abs(myPlayer.mesh.position.z - logData.z) < 0.95) {
                const dx = myPlayer.mesh.position.x - logData.mesh.position.x;
                if (Math.abs(dx) < logData.halfLength + 0.3) {
                    myPlayer.onLog = true;
                    myPlayer.mesh.position.x += logData.speed * delta;
                    myPlayer.mesh.position.x = Math.max(-36.5, Math.min(36.5, myPlayer.mesh.position.x));
                }
            }
        });
    }

    if (!gameOver) {
        nearMissCooldown -= delta;
        for (const carData of worldGen.activeCars) {
            const cx = carData.mesh.position.x;
            const cz = carData.mesh.position.z;
            if (Math.abs(cz - myPlayer.mesh.position.z) < 2.5 && Math.abs(cx - myPlayer.mesh.position.x) < 5 && Math.abs(cx - myPlayer.mesh.position.x) > 1.8 && nearMissCooldown <= 0) {
                cameraShake = Math.max(cameraShake, 0.5);
                audioManager.playSound(240, 'sawtooth', 0.12, 0.06);
                nearMissCooldown = 1.2;
                break;
            }
        }
    }

    for (let i = activeParticles.length - 1; i >= 0; i--) {
        const p = activeParticles[i];
        p.life -= delta;
        if (p.life <= 0) {
            if (scene) scene.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            activeParticles.splice(i, 1);
            continue;
        }
        p.mesh.position.x += p.vx * delta;
        p.mesh.position.y += p.vy * delta;
        p.mesh.position.z += p.vz * delta;
        p.vy -= 12 * delta;
        p.mesh.material.opacity = p.life / 0.6;
    }

    const prevX = myPlayer.mesh.position.x;
    const prevZ = myPlayer.mesh.position.z;

    const playerRowZ = Math.round(myPlayer.mesh.position.z / 2) * 2;
    const playerRowType = worldGen.worldLayout.get(playerRowZ) ?? 'default';
    const onIce = currentStage === 'GLACIAR' && playerRowType === 'ice';

    if (sabotageTimer > 0) {
        sabotageTimer -= delta;
        
        const sabAlert = document.getElementById('sabotage-alert');
        if (sabAlert) {
            let sabText = "";
            if (activeSabotage === 'freeze') sabText = "¡TE HAN CONGELADO!";
            else if (activeSabotage === 'reverse') sabText = "¡CONTROLES INVERTIDOS!";
            else if (activeSabotage === 'blind') sabText = "¡TE HAN METIDO A LA NIEBLA!";
            sabAlert.innerText = `${sabText}\n${sabotageTimer.toFixed(1)}s`;
        }

        if (activeSabotage === 'reverse') myPlayer.mesh.rotation.y += delta * 8;
        
        if (sabotageTimer <= 0) {
            activeSabotage = null;
            scene.fog = null;
            if (sabAlert) sabAlert.style.display = 'none';

            if (iceCubeMesh && iceCubeMesh.parent) {
                iceCubeMesh.parent.remove(iceCubeMesh);
            }

            myPlayer.mesh.traverse(c => { 
                if(c.material && c.isMesh && c.userData.origColor !== undefined) {
                    c.material.color.setHex(c.userData.origColor);
                }
            });
        }
    }

    let effW = keys.w, effS = keys.s, effA = keys.a, effD = keys.d;
    if (activeSabotage === 'freeze') {
        effW = effS = effA = effD = false; 
    } else if (activeSabotage === 'reverse') {
        effW = keys.s; effS = keys.w; effA = keys.d; effD = keys.a;
    }

    if (onIce) {
        const accel = 28 * sprint;
        const targetRot = Math.atan2((effA ? -1 : effD ? 1 : 0), (effW ? -1 : effS ? 1 : 0));
        if (effW) myPlayer.iceVelocityZ -= accel * delta;
        if (effS) myPlayer.iceVelocityZ += accel * delta;
        if (effA) myPlayer.iceVelocityX -= accel * delta;
        if (effD) myPlayer.iceVelocityX += accel * delta;
        myPlayer.mesh.rotation.y = THREE.MathUtils.lerp(myPlayer.mesh.rotation.y, targetRot, 15 * delta);

        const frictionFactor = currentDifficulty === 'HARDCORE' ? 0.94 : 0.88;
        const friction = Math.pow(frictionFactor, delta * 60); 
        myPlayer.iceVelocityX *= friction;
        myPlayer.iceVelocityZ *= friction;
        const maxV = 7 * sprint;
        myPlayer.iceVelocityX = Math.max(-maxV, Math.min(maxV, myPlayer.iceVelocityX));
        myPlayer.iceVelocityZ = Math.max(-maxV, Math.min(maxV, myPlayer.iceVelocityZ));
        
        if (Math.abs(myPlayer.iceVelocityX) > 0.05) { myPlayer.mesh.position.x += myPlayer.iceVelocityX * delta; moved = true; }
        if (Math.abs(myPlayer.iceVelocityZ) > 0.05) { myPlayer.mesh.position.z += myPlayer.iceVelocityZ * delta; moved = true; }
    } else {
        myPlayer.iceVelocityX *= 0.6; myPlayer.iceVelocityZ *= 0.6; 
        if (effW) { myPlayer.mesh.position.z -= baseSpeed; moved = true; }
        if (effS) { myPlayer.mesh.position.z += baseSpeed; moved = true; }
        if (effA) { myPlayer.mesh.position.x -= baseSpeed; moved = true; }
        if (effD) { myPlayer.mesh.position.x += baseSpeed; moved = true; }
    }

    if (moved) {
        const PR = 0.5; 
        for (const obs of worldGen.obstacleList) {
            if (Math.abs(obs.z - myPlayer.mesh.position.z) > 2.5) continue; 
            const px = myPlayer.mesh.position.x;
            const pz = myPlayer.mesh.position.z;
            let hit;
            if (obs.type === 'aabb') hit = Math.abs(px - obs.x) < obs.hw + PR && Math.abs(pz - obs.z) < obs.hd + PR;
            else { const dx = px - obs.x, dz = pz - obs.z; hit = dx * dx + dz * dz < obs.r2; }
            if (!hit) continue;
            
            let prevXClears, prevZClears;
            if (obs.type === 'aabb') {
                prevXClears = Math.abs(prevX - obs.x) >= obs.hw + PR || Math.abs(pz - obs.z) >= obs.hd + PR;
                prevZClears = Math.abs(px - obs.x) >= obs.hw + PR || Math.abs(prevZ - obs.z) >= obs.hd + PR;
            } else {
                const dz = pz - obs.z, dx = px - obs.x, dz2 = prevZ - obs.z, dx2 = prevX - obs.x;
                prevXClears = dx2 * dx2 + dz * dz >= obs.r2;
                prevZClears = dx * dx + dz2 * dz2 >= obs.r2;
            }
            if (prevXClears) myPlayer.mesh.position.x = prevX;
            else if (prevZClears) myPlayer.mesh.position.z = prevZ;
            else { myPlayer.mesh.position.x = prevX; myPlayer.mesh.position.z = prevZ; }
        }
        myPlayer.mesh.position.y = Math.abs(Math.sin(time * 10)) * 0.5;
        if (!onIce && activeSabotage !== 'reverse') {
            myPlayer.mesh.rotation.y = Math.atan2((keys.a ? -1 : keys.d ? 1 : 0), (keys.w ? -1 : keys.s ? 1 : 0));
        }
        networkManager.emitMove(myPlayer.mesh.position.x, myPlayer.mesh.position.z);
    } else {
        myPlayer.mesh.position.y = 0;
    }

    if (myPlayer.mesh.position.z < myPlayer.minZReached) {
        myPlayer.minZReached = myPlayer.mesh.position.z;
        myPlayer.score = Math.floor(-myPlayer.minZReached / 2);
        if (currentMode === 'SUPERVIVENCIA') {
            const scoreEl = document.getElementById('score-display');
            if (scoreEl) scoreEl.innerText = myPlayer.score;
        }
    }

    for (let i = worldGen.activeCoins.length - 1; i >= 0; i--) {
        const coin = worldGen.activeCoins[i];
        if (coin.collected) continue;
        
        coin.mesh.rotation.z += delta * 3;
        const dx = myPlayer.mesh.position.x - coin.mesh.position.x;
        const dz = myPlayer.mesh.position.z - coin.mesh.position.z;
        
        if (dx * dx + dz * dz < 2.25) { 
            coin.collected = true;
            if (coin.mesh.parent) coin.mesh.parent.remove(coin.mesh);
            
            if (networkManager.socket) {
                networkManager.socket.emit('itemCollected', { z: coin.z, type: coin.type });
            }
            
            if (coin.type === 'coin' || !coin.type) { 
                spawnParticles(coin.mesh.position.clone(), 0xFFD700, 10, 5);
                audioManager.playSound(880, 'sine', 0.18, 0.1);
                setTimeout(() => audioManager.playSound(1100, 'sine', 0.12, 0.08), 80);
                myPlayer.coinScore++;
                
                if (currentMode === 'FIEBRE DE PUNTOS') {
                    const scoreEl = document.getElementById('score-display');
                    if (scoreEl) scoreEl.innerText = `${myPlayer.coinScore}/${COINS_TO_WIN}`;
                    if (myPlayer.coinScore >= COINS_TO_WIN) { triggerWin(false); return; }
                } else {
                    myPlayer.score += 50; 
                    const scoreEl = document.getElementById('score-display');
                    if (scoreEl) scoreEl.innerText = myPlayer.score;
                }
            } else {
                let colorParticle = coin.type === 'freeze' ? 0x00FFFF : (coin.type === 'reverse' ? 0xFF00FF : 0x39FF14);
                spawnParticles(coin.mesh.position.clone(), colorParticle, 15, 6);
                audioManager.playSound(600, 'square', 0.15, 0.1); 
                
                if (networkManager.socket) {
                    networkManager.socket.emit('sabotageTriggered', { type: coin.type });
                }
            }
        }
    }

    camera.position.x += (myPlayer.mesh.position.x - camera.position.x) * Math.min(1, 6 * delta);
    camera.position.y = 14;
    if (currentMode === 'SUPERVIVENCIA') {
        const basePressure = currentDifficulty === 'HARDCORE' ? 1.8 : 0.8;
        const progressive = 1 + Math.min(myPlayer.score / 80, 1.5); 
        cameraZ -= basePressure * progressive * delta;
        camera.position.z = Math.min(myPlayer.mesh.position.z + 14, cameraZ + 20);
        if (!gameOver && myPlayer.mesh.position.z > cameraZ + 18) {
            triggerGameOver();
            return;
        }
    } else {
        camera.position.z = myPlayer.mesh.position.z + 14;
    }
    camera.lookAt(myPlayer.mesh.position);

    if (cameraShake > 0) {
        cameraShake -= delta * 4;
        if (cameraShake < 0) cameraShake = 0;
        const s = cameraShake * 0.4;
        camera.position.x += (Math.random() - 0.5) * s;
        camera.position.y += (Math.random() - 0.5) * s * 0.5;
    }

    const vigEl = document.getElementById('pressure-vignette');
    if (vigEl) {
        if (currentMode === 'SUPERVIVENCIA') {
            const dist = myPlayer.mesh.position.z - cameraZ;
            const t = Math.max(0, Math.min(1, (dist - 4) / 14));
            vigEl.style.background = `radial-gradient(ellipse at center, transparent 40%, rgba(255,0,0,${(t * 0.75).toFixed(2)}) 100%)`;
        } else {
            vigEl.style.background = 'none';
        }
    }

    worldGen.updateTerrain(myPlayer.mesh.position.z, currentStage, currentMode, currentDifficulty);

    // Animar la Nieve
    if (currentStage === 'GLACIAR' && window.snowSystem) {
        const positions = window.snowSystem.geometry.attributes.position.array;
        for (let i = 0; i < 1500; i++) {
            positions[i*3+1] -= delta * (3 + Math.random() * 2); 
            positions[i*3] += Math.sin(time + i) * delta * 2; 
            
            // Si tocan el piso o se quedan muy atrás del jugador
            if (positions[i*3+1] < -2 || positions[i*3+2] > camera.position.z + 10) {
                positions[i*3+1] = 20 + Math.random() * 15;
                // Siempre spawnear adelante del jugador
                positions[i*3+2] = camera.position.z - 20 - Math.random() * 80;
                positions[i*3] = camera.position.x - 50 + Math.random() * 100;
            }
        }
        window.snowSystem.geometry.attributes.position.needsUpdate = true;
    } 
    // Animar las Hojas
    else if (currentStage === 'VOXEL FOREST' && window.leavesSystem) {
        const positions = window.leavesSystem.geometry.attributes.position.array;
        const phases = window.leavesSystem.geometry.attributes.phase.array;
        for (let i = 0; i < 800; i++) {
            positions[i*3+1] -= delta * (1.5 + Math.random() * 1); 
            positions[i*3] += Math.sin(time * 2 + phases[i]) * delta * 3; 
            
            if (positions[i*3+1] < -2 || positions[i*3+2] > camera.position.z + 10) {
                positions[i*3+1] = 20 + Math.random() * 15;
                positions[i*3+2] = camera.position.z - 20 - Math.random() * 80;
                positions[i*3] = camera.position.x - 50 + Math.random() * 100;
            }
        }
        window.leavesSystem.geometry.attributes.position.needsUpdate = true;
    }
    // Animar Ráfagas Neón
    else if (currentStage === 'NEON CITY' && window.neonSystem) {
        const positions = window.neonSystem.geometry.attributes.position.array;
        for (let i = 0; i < 1000; i++) {
            positions[i*3+1] += delta * (2 + Math.random() * 3); 
            positions[i*3+2] += delta * (25 + Math.random() * 15); 
            
            if (positions[i*3+1] > 25 || positions[i*3+2] > camera.position.z + 5) {
                positions[i*3+1] = -2 + Math.random() * 5;
                positions[i*3+2] = camera.position.z - 60 - Math.random() * 60; 
                positions[i*3] = camera.position.x - 40 + Math.random() * 80;
            }
        }
        window.neonSystem.geometry.attributes.position.needsUpdate = true;
    }

    networkManager.updateRemotePlayers(time);
    const counterEl = document.getElementById('players-count');
    if (counterEl) counterEl.innerText = networkManager.getRemotePlayerCount() + 1;

    checkCollisions(delta);
    renderer.render(scene, camera);
}

function onWindowResize() {
    if (!camera || !renderer) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}