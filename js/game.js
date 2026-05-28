import * as THREE from 'three';
import { assetManager } from './modules/AssetManager.js';
import { audioManager } from './modules/AudioManager.js';
import { networkManager } from './modules/Network.js';
import { Player } from './modules/Player.js';
import { WorldGenerator } from './modules/WorldGenerator.js';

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

//SABOTAGING
let activeSabotage = null;
let sabotageTimer = 0;
let originalColor = '#FF4500';

// -- Assets Preloading --
// Ensure assets are loaded before game starts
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

function triggerGameOver() {
    if (gameOver) return;
    gameOver = true;
    document.getElementById('health-container').style.display = 'none';
    if(window.audioManager && window.audioManager.stopBGM) window.audioManager.stopBGM();
    if (currentMode === 'FIEBRE DE PUNTOS') {
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:50;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:16px;';
        overlay.innerHTML = `
            <p style="font-family:'Press Start 2P';color:#ff4444;font-size:1.5rem;text-shadow:2px 2px 0 #000;">ELIMINADO</p>
            <p style="font-family:'Press Start 2P';color:#00F0FF;font-size:0.8rem;">Reapareciendo en 2s...</p>
            <p style="font-family:'Press Start 2P';color:#FFD700;font-size:0.8rem;">Monedas: ${myPlayer.coinScore}/${COINS_TO_WIN}</p>`;
        document.body.appendChild(overlay);
        setTimeout(() => {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            if (myPlayer)    myPlayer.reset();
            const healthContainer = document.getElementById('health-container');
            if (healthContainer) {
                healthContainer.style.display = currentStage === 'VOXEL FOREST' ? 'block' : 'none';
            }
            document.getElementById('health-bar').style.width = '100%';
            // cameraOffset.set(0, 7, 7);
            cameraZ = 5;
            gameOver = false;
            window.isGameRunning = true;
        }, 2000);
        return;
    }

    const flash = document.createElement('div');
    flash.style.cssText = 'position:fixed;inset:0;background:#ff0000;opacity:0.8;z-index:50;pointer-events:none;transition:opacity 0.5s';
    document.body.appendChild(flash);
    requestAnimationFrame(() => { flash.style.opacity = '0'; });

    setTimeout(() => {
        if (flash.parentNode) flash.parentNode.removeChild(flash);
        const scoreEl = document.getElementById('gameover-score');
        if (scoreEl) scoreEl.innerText = myPlayer.score;
        document.querySelectorAll('.screen').forEach(s => { s.classList.remove('active'); s.classList.add('hidden'); });
        const goScreen = document.getElementById('gameover-screen');
        if (goScreen) { goScreen.classList.remove('hidden'); goScreen.classList.add('active'); }
    }, 600);
}

function triggerWin() {
    if (gameOver) return;
    gameOver = true;
    window.isGameRunning = false;
    const coinEl = document.getElementById('win-coins');
    if (coinEl) coinEl.innerText = myPlayer.coinScore;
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
            // Daño continuo por estar en el agua (aprox 2 segundos para morir en Hardcore, 3.3 en Normal)
            const waterDamageRate = currentDifficulty === 'HARDCORE' ? 50 : 30;
            myPlayer.health -= delta * waterDamageRate;
            
            // Actualizar la barra de vida en la UI
            document.getElementById('health-bar').style.width = Math.max(0, myPlayer.health) + '%';

            myPlayer.mesh.traverse(c => {
                if (c.isMesh && c.material) {
                    c.material.emissive = new THREE.Color(0x1a6fa0);
                    c.material.emissiveIntensity = Math.abs(Math.sin(Date.now() * 0.005)) * 0.6 + 0.2;
                }
            });
            
            if (myPlayer.health <= 0) {
                spawnParticles(myPlayer.mesh.position.clone(), 0x1a6fa0, 14, 5);
                audioManager.playSound(180, 'sine', 0.6, 0.12);
                triggerGameOver();
            }
        } else {
            // Recuperación lenta de vida o simplemente no hacer nada (se mantiene el daño)
            // Solo apagamos el efecto visual si estaba encendido
            if (myPlayer.health < 100 && myPlayer.health > 0) {
                myPlayer.mesh.traverse(c => {
                    if (c.isMesh && c.material && c.material.emissiveIntensity > 0) { 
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

    const vigEl = document.getElementById('pressure-vignette');
    if (vigEl && vigEl.parentNode) vigEl.parentNode.removeChild(vigEl);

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
        console.warn("Assets not loaded yet. Retrying in 500ms.");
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

    const skyColors = { 'NEON CITY': 0x0a0a1a, 'VOXEL FOREST': 0x87CEEB, 'GLACIAR': 0xb0c4de };
    const skyColor = skyColors[currentStage] || 0x0a0a1a;
    scene.background = new THREE.Color(skyColor);
    scene.fog = null;

    // Sistema de nieve para Glaciar
    if (!window.snowSystem) {
        const snowGeo = new THREE.BufferGeometry();
        const snowCount = 1500;
        const snowPos = new Float32Array(snowCount * 3);
        for(let i=0; i<snowCount; i++) {
            snowPos[i*3]   = (Math.random() - 0.5) * 120; // x
            snowPos[i*3+1] = Math.random() * 40; // y
            snowPos[i*3+2] = (Math.random() - 0.5) * 120; // z
        }
        snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
        const snowMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.3, transparent: true, opacity: 0.8 });
        window.snowSystem = new THREE.Points(snowGeo, snowMat);
    }
    scene.add(window.snowSystem);

    if (currentStage === 'GLACIAR') {
        audioManager.playBGM('./assets/sound/new/Glacial2.ogg');
    } else if (currentStage === 'NEON CITY') {
        audioManager.playBGM('./assets/sound/new/NeonCity2.ogg');
    } else if (currentStage === 'VOXEL FOREST') {
        audioManager.playBGM('./assets/sound/new/VoxelForest.ogg');
    } else {
        audioManager.stopBGM();
    }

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

    let selectedColor = window.playerColor || '#FF4500';
    myPlayer = new Player(scene, selectedColor);
    
    // Inicializar HUD de vida
    const healthContainer = document.getElementById('health-container');
    if (healthContainer) {
        healthContainer.style.display = currentStage === 'VOXEL FOREST' ? 'block' : 'none';
    }
    const healthBar = document.getElementById('health-bar');
    if (healthBar) healthBar.style.width = '100%';

    worldGen.updateTerrain(myPlayer.mesh.position.z, currentStage, currentMode, currentDifficulty);

    clock = new THREE.Clock(); 
    
    networkManager.init(scene);
    networkManager.joinGame(selectedColor);

    originalColor = selectedColor;

    // Escuchar los sabotajes entrantes
    if (networkManager.socket) {
        networkManager.socket.on('receiveSabotage', (data) => {
            activeSabotage = data.type;
            sabotageTimer = data.type === 'blind' ? 6.0 : (data.type === 'reverse' ? 5.0 : 3.0);
            
            // Aplicar el feedback visual inmediato al jugador víctima
            if (data.type === 'freeze') {
                myPlayer.mesh.traverse(c => { if(c.material && c.isMesh) c.material.color.setHex(0x00FFFF); });
            } else if (data.type === 'reverse') {
                myPlayer.mesh.traverse(c => { if(c.material && c.isMesh) c.material.color.setHex(0xFF00FF); });
            } else if (data.type === 'blind') {
                scene.fog = new THREE.Fog(0x39FF14, 1, 15); // La niebla tóxica
            }
        });
    }

    _keydownHandler = e => {
        const k = e.key.toLowerCase();
        if (keys.hasOwnProperty(k)) { keys[k] = true; }
    };
    _keyupHandler = e => {
        const k = e.key.toLowerCase();
        if (keys.hasOwnProperty(k)) { keys[k] = false; }
    };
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
        if (carData.radius !== undefined) {
            // Es una bola de nieve: la hacemos rodar sobre el eje Z (basado en su velocidad en X)
            carData.mesh.rotation.z -= (carData.speed * delta) / carData.radius;
        }
        if (carData.speed > 0 && carData.mesh.position.x >  50) {
            carData.mesh.position.x = -50;
            carData.mesh.updateWorldMatrix(false, false);
        }
        if (carData.speed < 0 && carData.mesh.position.x < -50) {
            carData.mesh.position.x =  50;
            carData.mesh.updateWorldMatrix(false, false);
        }
    });

    myPlayer.onLog = false;
    if (!gameOver) {
        worldGen.activeLogs.forEach(logData => {
            logData.mesh.position.x += logData.speed * delta;
            if (logData.speed > 0 && logData.mesh.position.x >  55) logData.mesh.position.x = -55;
            if (logData.speed < 0 && logData.mesh.position.x < -55) logData.mesh.position.x =  55;
            // Hacemos el hitbox en Z mucho más generoso (0.95) para que te considere sobre el tronco
            // desde que apenas vas entrando a la fila
            if (Math.abs(myPlayer.mesh.position.z - logData.z) < 0.95) {
                const dx = myPlayer.mesh.position.x - logData.mesh.position.x;
                // Extendemos el hitbox en X un poco más allá de la longitud visual del tronco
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
            if (Math.abs(cz - myPlayer.mesh.position.z) < 2.5 &&
                Math.abs(cx - myPlayer.mesh.position.x) < 5 &&
                Math.abs(cx - myPlayer.mesh.position.x) > 1.8 &&
                nearMissCooldown <= 0) {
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

    // Manejo del temporizador del sabotaje
    if (sabotageTimer > 0) {
        sabotageTimer -= delta;
        if (activeSabotage === 'reverse') {
            myPlayer.mesh.rotation.y += delta * 8; // Efecto visual extra: gira confundido
        }
        if (sabotageTimer <= 0) {
            // Restaurar a la normalidad
            activeSabotage = null;
            scene.fog = null;
            myPlayer.mesh.traverse(c => { 
                if(c.material && c.isMesh) c.material.color.setHex(parseInt(originalColor.replace('#', '0x'))); 
            });
        }
    }

    // Interceptar los controles según el sabotaje
    let effW = keys.w, effS = keys.s, effA = keys.a, effD = keys.d;

    if (activeSabotage === 'freeze') {
        effW = effS = effA = effD = false; // Nadie se mueve
    } else if (activeSabotage === 'reverse') {
        effW = keys.s; effS = keys.w; effA = keys.d; effD = keys.a; // Controles invertidos
    }

    if (onIce) {
        const accel = 28 * sprint;
        const targetRot = Math.atan2((effA ? -1 : effD ? 1 : 0), (effW ? -1 : effS ? 1 : 0));
        if (effW) myPlayer.iceVelocityZ -= accel * delta;
        if (effS) myPlayer.iceVelocityZ += accel * delta;
        if (effA) myPlayer.iceVelocityX -= accel * delta;
        if (effD) myPlayer.iceVelocityX += accel * delta;
        myPlayer.mesh.rotation.y = THREE.MathUtils.lerp(myPlayer.mesh.rotation.y, targetRot, 15 * delta);

        // Fricción: En hardcore el glaciar es súper resbaladizo (0.94) vs normal (0.88)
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
            if (obs.type === 'aabb') {
                hit = Math.abs(px - obs.x) < obs.hw + PR && Math.abs(pz - obs.z) < obs.hd + PR;
            } else {
                const dx = px - obs.x, dz = pz - obs.z;
                hit = dx * dx + dz * dz < obs.r2;
            }
            if (!hit) continue;
            let prevXClears, prevZClears;
            if (obs.type === 'aabb') {
                prevXClears = Math.abs(prevX - obs.x) >= obs.hw + PR || Math.abs(pz - obs.z) >= obs.hd + PR;
                prevZClears = Math.abs(px - obs.x) >= obs.hw + PR || Math.abs(prevZ - obs.z) >= obs.hd + PR;
            } else {
                const dz = pz - obs.z, dx = px - obs.x;
                const dz2 = prevZ - obs.z, dx2 = prevX - obs.x;
                prevXClears = dx2 * dx2 + dz * dz >= obs.r2;
                prevZClears = dx * dx + dz2 * dz2 >= obs.r2;
            }
            if (prevXClears) {
                myPlayer.mesh.position.x = prevX;
            } else if (prevZClears) {
                myPlayer.mesh.position.z = prevZ;
            } else {
                myPlayer.mesh.position.x = prevX;
                myPlayer.mesh.position.z = prevZ;
            }
        }
        myPlayer.mesh.position.y = Math.abs(Math.sin(time * 10)) * 0.5;
        if (!onIce) {
            myPlayer.mesh.rotation.y = Math.atan2(
                (keys.a ? -1 : keys.d ? 1 : 0),
                (keys.w ? -1 : keys.s ? 1 : 0)
            );
        }
        networkManager.emitMove(myPlayer.mesh.position.x, myPlayer.mesh.position.z);
    } else {
        myPlayer.mesh.position.y = 0;
    }

    // 1. Puntaje por distancia (Ahora se calcula siempre, sin importar el modo)
    if (myPlayer.mesh.position.z < myPlayer.minZReached) {
        myPlayer.minZReached = myPlayer.mesh.position.z;
        myPlayer.score = Math.floor(-myPlayer.minZReached / 2);
        
        // Solo actualizamos el texto del score con la distancia si estamos en SUPERVIVENCIA
        if (currentMode === 'SUPERVIVENCIA') {
            const scoreEl = document.getElementById('score-display');
            if (scoreEl) scoreEl.innerText = myPlayer.score;
        }
    }

    // 2. Recolección de Ítems y Sabotajes (Ahora puedes recogerlos en cualquier modo)
    for (let i = worldGen.activeCoins.length - 1; i >= 0; i--) {
        const coin = worldGen.activeCoins[i];
        if (coin.collected) continue;
        
        coin.mesh.rotation.z += delta * 3;
        const dx = myPlayer.mesh.position.x - coin.mesh.position.x;
        const dz = myPlayer.mesh.position.z - coin.mesh.position.z;
        
        // Si hay colisión con el ítem
        if (dx * dx + dz * dz < 2.25) { 
            coin.collected = true;
            if (coin.mesh.parent) coin.mesh.parent.remove(coin.mesh);
            
            // Validamos si es la moneda clásica o un sabotaje
            if (coin.type === 'coin' || !coin.type) { 
                spawnParticles(coin.mesh.position.clone(), 0xFFD700, 10, 5);
                audioManager.playSound(880, 'sine', 0.18, 0.1);
                setTimeout(() => audioManager.playSound(1100, 'sine', 0.12, 0.08), 80);
                myPlayer.coinScore++;
                
                // Si estamos en Fiebre de Puntos, actualiza el contador de victoria
                if (currentMode === 'FIEBRE DE PUNTOS') {
                    const scoreEl = document.getElementById('score-display');
                    if (scoreEl) scoreEl.innerText = `${myPlayer.coinScore}/${COINS_TO_WIN}`;
                    if (myPlayer.coinScore >= COINS_TO_WIN) { triggerWin(); return; }
                } else {
                    // Si estamos en Supervivencia, la moneda te da un bonus de puntos a la distancia
                    myPlayer.score += 50; 
                    const scoreEl = document.getElementById('score-display');
                    if (scoreEl) scoreEl.innerText = myPlayer.score;
                }
            } else {
                // Es un Sabotaje (Freeze, Reverse, Blind)
                let colorParticle = coin.type === 'freeze' ? 0x00FFFF : (coin.type === 'reverse' ? 0xFF00FF : 0x39FF14);
                spawnParticles(coin.mesh.position.clone(), colorParticle, 15, 6);
                audioManager.playSound(600, 'square', 0.15, 0.1); // Sonido de ataque
                
                // Emitir el evento por red para sabotear al rival
                if (networkManager.socket) {
                    networkManager.socket.emit('sabotageTriggered', { type: coin.type });
                }
            }
        }
    }

    camera.position.x += (myPlayer.mesh.position.x - camera.position.x) * Math.min(1, 6 * delta);
    camera.position.y = 14;
    if (currentMode === 'SUPERVIVENCIA') {
        // Presión de la cámara: 1.8 en hardcore (te come más rápido)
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

    if (window.snowSystem) {
        window.snowSystem.visible = (currentStage === 'GLACIAR');
        if (currentStage === 'GLACIAR') {
            const positions = window.snowSystem.geometry.attributes.position.array;
            for (let i = 0; i < 1500; i++) {
                positions[i*3+1] -= delta * (3 + Math.random() * 2); // velocidad de caída
                positions[i*3] += Math.sin(time + i) * delta * 2; // viento
                if (positions[i*3+1] < -2) {
                    positions[i*3+1] = 30 + Math.random() * 10;
                    positions[i*3+2] = camera.position.z - 40 + Math.random() * 60;
                    positions[i*3] = camera.position.x - 50 + Math.random() * 100;
                }
            }
            window.snowSystem.geometry.attributes.position.needsUpdate = true;
        }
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

let exercisesInitialized = false;
window.initExercises = function() {
    if (exercisesInitialized) return;
    exercisesInitialized = true;

    const setups = [
        { id: 'ej1-container', geo: new THREE.BoxGeometry(1, 1, 1),          mat: new THREE.MeshBasicMaterial({ color: 0xff007f, wireframe: true }) },
        { id: 'ej2-container', geo: new THREE.SphereGeometry(0.8, 16, 16),   mat: new THREE.MeshNormalMaterial() },
        { id: 'ej3-container', geo: new THREE.TorusGeometry(0.5, 0.2, 16, 100), mat: new THREE.MeshStandardMaterial({ color: 0x00f0ff }) },
        { id: 'ej4-container', geo: new THREE.ConeGeometry(0.8, 1.5, 32),    mat: new THREE.MeshStandardMaterial({ color: 0x32cd32 }) }
    ];

    setups.forEach(setup => {
        const cont = document.getElementById(setup.id);
        if (!cont) return;
        const sc  = new THREE.Scene();
        const cam = new THREE.PerspectiveCamera(50, cont.clientWidth / cont.clientHeight, 0.1, 10);
        cam.position.z = 3;
        const ren = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        ren.setSize(cont.clientWidth, cont.clientHeight);
        cont.appendChild(ren.domElement);
        sc.add(new THREE.AmbientLight(0xffffff, 0.8));
        const dl = new THREE.DirectionalLight(0xffffff, 1);
        dl.position.set(2, 2, 2);
        sc.add(dl);
        const mesh = new THREE.Mesh(setup.geo, setup.mat);
        sc.add(mesh);
        (function animEj() {
            requestAnimationFrame(animEj);
            mesh.rotation.x += 0.01;
            mesh.rotation.y += 0.02;
            ren.render(sc, cam);
        })();
    });
};
