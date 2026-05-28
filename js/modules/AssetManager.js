import * as THREE from 'three';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { poolManager } from './ObjectPool.js';

export class AssetManager {
    constructor() {
        this.loadedModels = {};
    }

    /**
     * Loads a single scenery asset
     * @param {string} folder 
     * @param {string} name 
     * @param {number} customScale
     * @returns {Promise<THREE.Group>}
     */
    loadSceneryAsset(folder, name, customScale = 0.5) {
        return new Promise((resolve) => {
            const mtlLoader = new MTLLoader();
            mtlLoader.setPath(`./assets/scene/${folder}/`);
            mtlLoader.load(`${name}.mtl`, (materials) => {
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
                objLoader.setPath(`./assets/scene/${folder}/`);
                objLoader.load(`${name}.obj`, (object) => {
                    object.scale.set(customScale, customScale, customScale);
                    object.traverse(c => {
                        if (c.isMesh) {
                            c.castShadow = true;
                            c.receiveShadow = true;
                        }
                    });
                    resolve(object);
                }, undefined, () => resolve(null));
            });
        });
    }

    /**
     * Preloads all required assets for the game and registers them in the pool.
     */
    async preloadAllAssets() {
        const assetsToLoad = [
            { category: 'CARS', folder: 'city', names: ['schoolbus', 'car', 'taxi', 'police', 'ambulance', 'firefighter'] },
            { category: 'NEON CITY', folder: 'city', names: ['sign', 'fence', 'manhole'] },
            { category: 'NEON CITY', folder: 'lanterns', names: ['lantern'] },
            { category: 'VOXEL FOREST', folder: 'nature', names: ['birch', 'bush', 'flower', 'smallbirch', 'smalltree'] },
            { category: 'GLACIAR', folder: 'nature', names: ['smallpruce', 'tree', 'spruce', 'tree001', 'tree002', 'tree003'] },
            { category: 'GLACIAR', folder: 'igloo', names: ['igloo'], scale: 3.5 },
            { category: 'GLACIAR', folder: 'snowman', names: ['snowman'], scale: 0.6 },
            { category: 'GLACIAR', folder: 'cliffs', names: ['Plane.005', 'Plane.015', 'Plane.026', 'Plane.058'], scale: 3.5 }
        ];

        for (const assetGroup of assetsToLoad) {
            if (!this.loadedModels[assetGroup.category]) {
                this.loadedModels[assetGroup.category] = [];
            }
            
            for (const name of assetGroup.names) {
                const poolKey = `${assetGroup.category}_${name}`;
                const model = await this.loadSceneryAsset(assetGroup.folder, name, assetGroup.scale || 0.5);
                
                if (model) {
                    // Save to our loaded models list
                    this.loadedModels[assetGroup.category].push({ name, poolKey, prototype: model });
                    
                    // Register the model prototype in the ObjectPool
                    // We preload a few instances depending on the type
                    const initialCount = assetGroup.category === 'CARS' ? 10 : 20;
                    poolManager.registerPool(poolKey, model, initialCount);
                }
            }
        }
        
        console.log("All assets loaded and pooled.");
    }
    
    /**
     * Gets a random model's poolKey from a specific category
     */
    getRandomModelPoolKey(category) {
        const models = this.loadedModels[category];
        if (!models || models.length === 0) return null;
        
        const randIndex = Math.floor(Math.random() * models.length);
        return models[randIndex].poolKey;
    }
}

export const assetManager = new AssetManager();
