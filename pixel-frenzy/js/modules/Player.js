import * as THREE from 'three';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

function createFaceTexture(color) {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#000';
    ctx.fillRect(30, 40, 20, 20);
    ctx.fillRect(80, 40, 20, 20);
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    return texture;
}

export function createPlayerModel(avatarId) {
    const group = new THREE.Group();
    const customModels = ['duck', 'piggy', 'cat'];

    if (customModels.includes(avatarId)) {
        const mtlLoader = new MTLLoader();
        mtlLoader.setPath('./assets/');
        mtlLoader.load(`${avatarId}.mtl`, (materials) => {
            materials.preload();
            for (const key in materials.materials) {
                const mat = materials.materials[key];
                mat.side = THREE.DoubleSide;
                mat.transparent = false;
                mat.opacity = 1.0;
                if (mat.map) mat.map.magFilter = THREE.NearestFilter;
            }
            const objLoader = new OBJLoader();
            objLoader.setMaterials(materials);
            objLoader.setPath('./assets/');
            objLoader.load(`${avatarId}.obj`, (object) => {
                object.scale.set(0.125, 0.125, 0.125);
                object.position.y = 0.5;
                object.rotation.y = Math.PI;
                group.add(object);
            });
        });
        return group;
    }

    const faceTex = createFaceTexture(avatarId || '#FFFFFF');
    const bodyMat = new THREE.MeshStandardMaterial({ color: avatarId || '#FFFFFF' });
    const headMat = new THREE.MeshStandardMaterial({ map: faceTex });
    const materials = [bodyMat, bodyMat, bodyMat, bodyMat, headMat, bodyMat];

    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1.5, 1), bodyMat);
    body.position.y = 0.75;
    body.castShadow = true;
    group.add(body);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), materials);
    head.position.y = 1.9;
    head.castShadow = true;
    group.add(head);

    return group;
}

export class Player {
    constructor(scene, color) {
        this.mesh = createPlayerModel(color);
        scene.add(this.mesh);
        this.reset();
    }

    reset() {
        this.mesh.position.set(0, 0, 0);
        this.iceVelocityX = 0;
        this.iceVelocityZ = 0;
        this.waterTimer = 0;
        this.health = 100;
        this.onLog = false;
        this.minZReached = 0;
        this.score = 0;
        this.coinScore = 0;
        this.isDead = false;
        
        // Reset emissive effects from water damage
        this.mesh.traverse(c => {
            if (c.isMesh && c.material) c.material.emissiveIntensity = 0;
        });
    }

    destroy(scene) {
        if (this.mesh && scene) {
            scene.remove(this.mesh);
        }
    }
}
