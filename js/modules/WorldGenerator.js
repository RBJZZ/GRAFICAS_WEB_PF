import * as THREE from 'three';
import { assetManager } from './AssetManager.js';
import { poolManager } from './ObjectPool.js';

let globalSeed = 12345;
function seededRandom() {
    globalSeed = (globalSeed * 9301 + 49297) % 233280;
    return globalSeed / 233280;
}

export class WorldGenerator {
    constructor(scene) {
        this.scene = scene;
        this.activeRows = new Map();
        this.worldLayout = new Map();
        this.worldDirections = new Map();
        this.obstacleList = [];
        this.activeCars = [];
        this.activeLogs = [];
        this.activeCoins = [];
        
        this.sharedGeometries = {
            tile: new THREE.BoxGeometry(2, 1, 2),
            mark: new THREE.BoxGeometry(0.25, 0.02, 1.2),
            waterRipple: new THREE.CircleGeometry(0.4, 8),
            iceCrack: new THREE.BoxGeometry(0.1, 0.02, 1.2),
            coin: new THREE.CylinderGeometry(0.4, 0.4, 0.12, 16)
        };
        
        this.sharedMaterials = {
            road: [new THREE.MeshStandardMaterial({ color: 0x111111 }), new THREE.MeshStandardMaterial({ color: 0x0d0d0d })],
            sidewalk: [new THREE.MeshStandardMaterial({ color: 0x212f3d }), new THREE.MeshStandardMaterial({ color: 0x2c3e50 }), new THREE.MeshStandardMaterial({ color: 0x1c2833 })],
            water: [new THREE.MeshStandardMaterial({ color: 0x1a6fa0, roughness: 0.05, metalness: 0.3 })],
            path: [new THREE.MeshStandardMaterial({ color: 0x8b4513 }), new THREE.MeshStandardMaterial({ color: 0x7a3b10 })],
            grass: [new THREE.MeshStandardMaterial({ color: 0x2ecc71 }), new THREE.MeshStandardMaterial({ color: 0x27ae60 }), new THREE.MeshStandardMaterial({ color: 0x229954 })],
            ice: [new THREE.MeshStandardMaterial({ color: 0x85c1e9, roughness: 0.02, metalness: 0.4 })],
            snowball: [new THREE.MeshStandardMaterial({ color: 0xd4e6f1, roughness: 0.9 })],
            snow: [new THREE.MeshStandardMaterial({ color: 0xffffff }), new THREE.MeshStandardMaterial({ color: 0xebf5fb }), new THREE.MeshStandardMaterial({ color: 0xaed6f1 })],
            mark: new THREE.MeshStandardMaterial({ color: 0xFFFFFF, emissive: 0x888888 }),
            waterRipple: new THREE.MeshStandardMaterial({ color: 0x5dade2, emissive: 0x2e86c1, emissiveIntensity: 0.5, roughness: 0 }),
            iceCrack: new THREE.MeshStandardMaterial({ color: 0xadd8e6, emissive: 0x85c1e9, emissiveIntensity: 0.6 }),
            coin: new THREE.MeshStandardMaterial({ color: 0xFFD700, emissive: 0xFFAA00, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.2 }),
            fallbackObs: new THREE.MeshStandardMaterial({ color: 0x85929e })
        };
    }

    precomputeWorldLayout(currentStage) {
        this.worldLayout.clear();
        this.worldDirections.clear();
        globalSeed = currentStage.length * 1000;

        if (currentStage === 'NEON CITY') {
            for (let z = -10; z <= 200; z += 2) this.worldLayout.set(z, 'sidewalk');
            let z = -12;
            while (z > -2000) {
                const numSidewalk = 2 + Math.floor(seededRandom() * 3);
                for (let i = 0; i < numSidewalk; i++) { this.worldLayout.set(z, 'sidewalk'); z -= 2; }
                const numLanes = seededRandom() > 0.45 ? 2 : 1;
                const dir = seededRandom() > 0.5 ? 1 : -1;
                for (let i = 0; i < numLanes; i++) {
                    this.worldLayout.set(z, 'road');
                    this.worldDirections.set(z, numLanes === 2 && i === 1 ? -dir : dir);
                    z -= 2;
                }
            }
        } else if (currentStage === 'VOXEL FOREST') {
            for (let z = -10; z <= 200; z += 2) this.worldLayout.set(z, 'grass');
            let z = -12;
            while (z > -2000) {
                const numGrass = 2 + Math.floor(seededRandom() * 3);
                for (let i = 0; i < numGrass; i++) { this.worldLayout.set(z, 'grass'); z -= 2; }
                if (seededRandom() > 0.45) {
                    this.worldLayout.set(z, 'path'); z -= 2;
                    const numWater = 1 + Math.floor(seededRandom() * 3);
                    for (let i = 0; i < numWater; i++) { this.worldLayout.set(z, 'water'); z -= 2; }
                    this.worldLayout.set(z, 'path'); z -= 2;
                }
            }
        } else {
            for (let z = -10; z <= 200; z += 2) this.worldLayout.set(z, 'snow');
            let z = -12;
            while (z > -2000) {
                const numSnow = 2 + Math.floor(seededRandom() * 3);
                for (let i = 0; i < numSnow; i++) { this.worldLayout.set(z, 'snow'); z -= 2; }
                if (seededRandom() > 0.35) {
                    const numLanes = seededRandom() > 0.5 ? 2 : 1;
                    const dir = seededRandom() > 0.5 ? 1 : -1;
                    for (let i = 0; i < numLanes; i++) {
                        this.worldLayout.set(z, 'snowball');
                        this.worldDirections.set(z, numLanes === 2 && i === 1 ? -dir : dir);
                        z -= 2;
                    }
                }
                if (seededRandom() > 0.5) {
                    const numIce = 1 + (seededRandom() > 0.6 ? 1 : 0);
                    for (let i = 0; i < numIce; i++) { this.worldLayout.set(z, 'ice'); z -= 2; }
                }
            }
        }
    }

    async generateRow(z, currentStage, currentMode, currentDifficulty) {
        if (this.activeRows.has(z)) return;
        globalSeed = Math.abs(z * 123456) + 1;

        const rowGroup = new THREE.Group();
        const rowData = { group: rowGroup, type: 'pending', rowCars: [], pooledObjects: [] };
        this.activeRows.set(z, rowData);

        const safeDefault = { 'NEON CITY': 'sidewalk', 'VOXEL FOREST': 'grass', 'GLACIAR': 'snow' }[currentStage] || 'sidewalk';
        const type = this.worldLayout.get(z) ?? safeDefault;
        rowData.type = type;

        let matList, tileY;
        if (currentStage === 'NEON CITY') {
            tileY = type === 'road' ? -0.6 : -0.4;
            matList = type === 'road' ? this.sharedMaterials.road : this.sharedMaterials.sidewalk;
        } else if (currentStage === 'VOXEL FOREST') {
            if (type === 'water') { tileY = -0.8; matList = this.sharedMaterials.water; }
            else if (type === 'path') { tileY = -0.6; matList = this.sharedMaterials.path; }
            else { tileY = -0.5 + seededRandom() * 0.1; matList = this.sharedMaterials.grass; }
        } else {
            if (type === 'ice') { tileY = -0.7; matList = this.sharedMaterials.ice; }
            else if (type === 'snowball') { tileY = -0.55; matList = this.sharedMaterials.snowball; }
            else { tileY = -0.5 + seededRandom() * 0.1; matList = this.sharedMaterials.snow; }
        }

        for (let x = -40; x <= 40; x += 2) {
            const mat = matList[Math.floor(seededRandom() * matList.length)];
            const tile = new THREE.Mesh(this.sharedGeometries.tile, mat);
            tile.position.set(x, tileY, z);
            tile.receiveShadow = true;
            rowGroup.add(tile);
        }

        if (currentStage === 'NEON CITY' && type === 'road') {
            for (let x = -32; x <= 32; x += 8) {
                const mark = new THREE.Mesh(this.sharedGeometries.mark, this.sharedMaterials.mark);
                mark.position.set(x, tileY + 0.51, z);
                rowGroup.add(mark);
            }
        }

        if (currentStage === 'NEON CITY') {
            const bColors = [0x1a2a3a, 0x2c3e50, 0x1c2833, 0x212f3d, 0x0d1b2a];
            [-42, 42].forEach(bx => {
                const h = 3 + Math.floor(seededRandom() * 5);
                const bldg = new THREE.Mesh(new THREE.BoxGeometry(8, h, 2.2), new THREE.MeshStandardMaterial({ color: bColors[Math.floor(seededRandom() * bColors.length)], roughness: 0.8 }));
                bldg.position.set(bx, h / 2 - 0.5, z);
                bldg.castShadow = true;
                rowGroup.add(bldg);
                this.obstacleList.push({ type: 'aabb', x: -42, z, hw: 4.5, hd: 1.3 });
                this.obstacleList.push({ type: 'aabb', x: 42, z, hw: 4.5, hd: 1.3 });
            });
        }
        
        if (currentStage === 'VOXEL FOREST') {
            [-38, 38].forEach(bx => {
                const h = 3 + seededRandom() * 3;
                const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0x5c3d11 }));
                trunk.position.set(bx, 0.25, z);
                rowGroup.add(trunk);
                const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.4, h, 7), new THREE.MeshStandardMaterial({ color: 0x1e8a1a }));
                canopy.position.set(bx, 1.5 + h * 0.5, z);
                rowGroup.add(canopy);
                this.obstacleList.push({ type: 'aabb', x: bx, z, hw: 1.5, hd: 1.2 });
            });
        }

        if (currentStage === 'GLACIAR') {
            [-38, 38].forEach(bx => {
                const h = 1.2 + seededRandom() * 1.5;
                const wall = new THREE.Mesh(new THREE.BoxGeometry(3.5, h, 2.2), new THREE.MeshStandardMaterial({ color: 0x9ec9e2, roughness: 0.05, metalness: 0.3 }));
                wall.position.set(bx, h * 0.5 - 0.4, z);
                rowGroup.add(wall);
                this.obstacleList.push({ type: 'aabb', x: bx, z, hw: 2.0, hd: 1.3 });
            });
        }

        if (this.scene) this.scene.add(rowGroup);

        if (currentStage === 'NEON CITY' && type === 'road') {
            const direction = this.worldDirections.get(z) ?? (seededRandom() > 0.5 ? 1 : -1);
            const isHardcore = currentDifficulty === 'HARDCORE';
            const numCars = isHardcore ? (3 + Math.floor(seededRandom() * 2)) : (seededRandom() > 0.5 ? 2 : 1);
            const speed = (3.5 + seededRandom() * 3.5) * direction * (isHardcore ? 1.7 : 1.0);
            const gap = 100 / numCars;
            
            for (let i = 0; i < numCars; i++) {
                let poolKey = null;
                const models = assetManager.loadedModels['CARS'];
                if (models && models.length > 0) {
                    poolKey = models[Math.floor(seededRandom() * models.length)].poolKey;
                }

                let car;
                if (poolKey) {
                    car = poolManager.get(poolKey);
                    car.scale.set(2.5, 2.5, 2.5);
                    rowData.pooledObjects.push({ key: poolKey, obj: car });
                } else {
                    car = new THREE.Mesh(new THREE.BoxGeometry(4, 1.5, 2), new THREE.MeshStandardMaterial({ color: 0xff4444 }));
                }
                
                const startX = -50 + i * gap + (seededRandom() * gap * 0.4);
                car.position.set(startX, -0.1, z);
                car.rotation.y = direction === 1 ? Math.PI / 2 : -Math.PI / 2;
                rowGroup.add(car);
                
                const carData = { mesh: car, speed };
                rowData.rowCars.push(carData);
                this.activeCars.push(carData);
            }
        } 
        else if (currentStage === 'NEON CITY' && type === 'sidewalk' && Math.abs(z) > 10 && seededRandom() > 0.25) {
            this.placeObstacles(rowGroup, rowData, 'NEON CITY', z, currentDifficulty === 'HARDCORE' ? 8 : 4);
        } 
        else if (currentStage === 'GLACIAR' && type === 'snowball') {
            const direction = this.worldDirections.get(z) ?? (seededRandom() > 0.5 ? 1 : -1);
            const isHardcore = currentDifficulty === 'HARDCORE';
            const numBalls = isHardcore ? (seededRandom() > 0.5 ? 3 : 2) : (seededRandom() > 0.5 ? 2 : 1);
            const speed = (4 + seededRandom() * 3.5) * direction * (isHardcore ? 1.7 : 1.0);
            const gap = 100 / numBalls;
            for (let i = 0; i < numBalls; i++) {
                const radius = (1.3 + seededRandom() * 0.9) * (isHardcore ? 1.5 : 1.0);
                const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 10), new THREE.MeshStandardMaterial({ color: 0xd6eaf8, roughness: 0.95 }));
                const startX = -50 + i * gap + (seededRandom() * gap * 0.4);
                ball.position.set(startX, radius - 0.1, z);
                ball.castShadow = true;
                rowGroup.add(ball);
                const ballData = { mesh: ball, speed, radius };
                rowData.rowCars.push(ballData);
                this.activeCars.push(ballData);
            }
        }
        else if (currentStage === 'VOXEL FOREST' && type === 'water') {
            const isHardcore = currentDifficulty === 'HARDCORE';
            const direction = (Math.abs(z) % 4 === 0) ? 1 : -1;
            const numLogs = isHardcore ? (2 + Math.floor(seededRandom() * 2)) : (3 + Math.floor(seededRandom() * 3));
            const speedMultiplier = 1 + seededRandom() * 0.5;
            const speed = (2.5 + seededRandom() * 2.0) * speedMultiplier * direction * (isHardcore ? 1.7 : 1.0);
            
            const gap = 110 / numLogs;
            for (let i = 0; i < numLogs; i++) {
                const logLength = (3.5 + seededRandom() * 2.5) * (isHardcore ? 0.7 : 1.0);
                const log = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, logLength, 8), new THREE.MeshStandardMaterial({ color: 0x8B4513, roughness: 0.95 }));
                log.rotation.z = Math.PI / 2;
                const startX = -55 + i * gap + (seededRandom() * gap * 0.4);
                log.position.set(startX, 0.2, z);
                log.castShadow = true;
                rowGroup.add(log);
                this.activeLogs.push({ mesh: log, speed, halfLength: logLength / 2, z });
            }
        }
        else if (currentStage === 'VOXEL FOREST' && type === 'grass' && Math.abs(z) > 10 && seededRandom() > 0.25) {
            this.placeObstacles(rowGroup, rowData, 'VOXEL FOREST', z, currentDifficulty === 'HARDCORE' ? 8 : 4);
        }
        else if (currentStage === 'GLACIAR' && type === 'snow' && Math.abs(z) > 10 && seededRandom() > 0.25) {
            this.placeObstacles(rowGroup, rowData, 'GLACIAR', z, currentDifficulty === 'HARDCORE' ? 8 : 4);
        }

        // ÍTEMS: AHORA EMITEN LUZ PROPIA AL SUELO (Iluminación Focal Dinámica)
        if (type !== 'road' && type !== 'water' && type !== 'snowball' && Math.abs(z) > 10) {
            const randomSabotage = seededRandom();
            if (randomSabotage > 0.95) { 
                const freeze = new THREE.Mesh(new THREE.OctahedronGeometry(0.4), new THREE.MeshStandardMaterial({ color: 0x00FFFF, emissive: 0x00FFFF, emissiveIntensity: 1 }));
                freeze.position.set((seededRandom() - 0.5) * 40, 1.5, z);
                // LUZ CYAN
                const light = new THREE.PointLight(0x00FFFF, 1, 3);
                freeze.add(light);
                rowGroup.add(freeze);
                this.activeCoins.push({ mesh: freeze, z, collected: false, type: 'freeze' });
            } else if (randomSabotage > 0.90) { 
                const reverse = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0xFF00FF, emissive: 0xFF00FF, emissiveIntensity: 1 }));
                reverse.position.set((seededRandom() - 0.5) * 40, 1.5, z);
                // LUZ MAGENTA
                const light = new THREE.PointLight(0xFF00FF, 1, 3);
                reverse.add(light);
                rowGroup.add(reverse);
                this.activeCoins.push({ mesh: reverse, z, collected: false, type: 'reverse' });
            } else if (randomSabotage > 0.85) { 
                const blind = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 8, 16), new THREE.MeshStandardMaterial({ color: 0x39FF14, emissive: 0x39FF14, emissiveIntensity: 1 }));
                blind.position.set((seededRandom() - 0.5) * 40, 1.5, z);
                blind.rotation.x = Math.PI / 2;
                // LUZ VERDE
                const light = new THREE.PointLight(0x39FF14, 1, 3);
                blind.add(light);
                rowGroup.add(blind);
                this.activeCoins.push({ mesh: blind, z, collected: false, type: 'blind' });
            }
        }

        if (currentMode === 'FIEBRE DE PUNTOS' && type !== 'road' && type !== 'water' && type !== 'snowball' && Math.abs(z) > 10) {
            if (seededRandom() > 0.55) { 
                const coin = new THREE.Mesh(this.sharedGeometries.coin, this.sharedMaterials.coin);
                coin.position.set((seededRandom() - 0.5) * 60, 1.5, z);
                coin.rotation.x = Math.PI / 2;
                // LUZ DORADA
                const light = new THREE.PointLight(0xFFD700, 1, 4);
                coin.add(light);
                rowGroup.add(coin);
                this.activeCoins.push({ mesh: coin, z, collected: false, type: 'coin' });
            }
        }
    }

    placeObstacles(rowGroup, rowData, category, z, maxCount) {
        const numObs = Math.floor(seededRandom() * maxCount) + 1;
        const totalSlots = 10;
        const slotSize = 80 / totalSlots;
        const availableSlots = Array.from({length: totalSlots}, (_, i) => i);
        
        for (let i = availableSlots.length - 1; i > 0; i--) {
            const j = Math.floor(seededRandom() * (i + 1));
            [availableSlots[i], availableSlots[j]] = [availableSlots[j], availableSlots[i]];
        }

        const actualNumObs = Math.min(numObs, totalSlots);

        for (let i = 0; i < actualNumObs; i++) {
            let obs;
            let poolKey = null;
            const models = assetManager.loadedModels[category];
            if (models && models.length > 0) {
                poolKey = models[Math.floor(seededRandom() * models.length)].poolKey;
            }

            if (poolKey) {
                obs = poolManager.get(poolKey);
                const randomFactor = 0.8 + seededRandom() * 0.4;
                obs.scale.multiplyScalar(randomFactor);
                obs.rotation.y = seededRandom() * Math.PI * 2;
                rowData.pooledObjects.push({ key: poolKey, obj: obs });
            } else {
                const h = 1 + seededRandom() * 2;
                obs = new THREE.Mesh(new THREE.BoxGeometry(1, h, 1), this.sharedMaterials.fallbackObs);
                obs.position.y = h / 2;
            }
            
            const slotIndex = availableSlots[i];
            const baseX = -40 + (slotIndex * slotSize) + (slotSize / 2);
            const jitter = (seededRandom() - 0.5) * (slotSize * 0.6); 
            
            obs.position.x = baseX + jitter;
            obs.position.z = z;
            rowGroup.add(obs);
            obs.updateWorldMatrix(true, true);
            
            const _bbox = new THREE.Box3().setFromObject(obs);
            if (!_bbox.isEmpty()) {
                const _sz  = new THREE.Vector3();
                _bbox.getSize(_sz);
                this.obstacleList.push({ 
                    type: 'aabb', 
                    x: obs.position.x, 
                    z: z, 
                    hw: Math.min(Math.max(_sz.x / 2, 0.3), 0.5),
                    hd: Math.min(Math.max(_sz.z / 2, 0.3), 0.8) 
                });
            } else {
                this.obstacleList.push({ type: 'aabb', x: obs.position.x, z: z, hw: 0.5, hd: 0.5 });
            }
        }
    }

    removeRow(z) {
        const row = this.activeRows.get(z);
        this.activeRows.delete(z);
        if (!row) return;

        this.activeCoins = this.activeCoins.filter(c => {
            if (c.z === z) { if (!c.collected && c.mesh.parent) c.mesh.parent.remove(c.mesh); return false; }
            return true;
        });

        for (const carData of row.rowCars) {
            const idx = this.activeCars.indexOf(carData);
            if (idx !== -1) this.activeCars.splice(idx, 1);
        }
        
        this.activeLogs = this.activeLogs.filter(l => l.z !== z);
        this.obstacleList = this.obstacleList.filter(o => o.z !== z);

        if (row.pooledObjects) {
            for (const pooled of row.pooledObjects) {
                poolManager.release(pooled.key, pooled.obj);
            }
        }

        if (this.scene) {
            this.scene.remove(row.group);
        }
    }

    updateTerrain(playerZ, currentStage, currentMode, currentDifficulty) {
        const snap = Math.round(playerZ / 2) * 2;
        for (let i = -55; i <= 12; i++) {
            const z = snap + i * 2;
            if (!this.activeRows.has(z)) this.generateRow(z, currentStage, currentMode, currentDifficulty);
        }
        for (const [z] of this.activeRows) {
            if (z > snap + 24 || z < snap - 120) this.removeRow(z);
        }
    }
    
    reset() {
        for (const [z] of this.activeRows) {
            this.removeRow(z);
        }
        this.activeRows.clear();
        this.worldLayout.clear();
        this.worldDirections.clear();
        this.obstacleList = [];
        this.activeCars = [];
        this.activeLogs = [];
        this.activeCoins = [];
    }
}