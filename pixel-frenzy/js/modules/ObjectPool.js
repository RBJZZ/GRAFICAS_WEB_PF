import * as THREE from 'three';

export class ObjectPool {
    constructor() {
        this.pools = new Map();
    }

    /**
     * @param {string} key - The unique identifier for this pool (e.g., 'car_police', 'tree')
     * @param {THREE.Object3D} prototype - The mesh/group to clone
     * @param {number} initialSize - Initial number of instances to create
     */
    registerPool(key, prototype, initialSize = 0) {
        if (!this.pools.has(key)) {
            this.pools.set(key, {
                prototype: prototype,
                available: [],
                inUse: []
            });
            for (let i = 0; i < initialSize; i++) {
                this.expandPool(key);
            }
        }
    }

    expandPool(key) {
        const pool = this.pools.get(key);
        if (!pool) return;
        
        // Use standard clone. We do NOT use cloneAndOwnMaterials because 
        // we won't dispose the materials during runtime anymore.
        const clone = pool.prototype.clone(true);
        
        // We do NOT disable frustum culling. Instead we compute bounding spheres
        // so culling works properly.
        clone.traverse(child => {
            if (child.isMesh) {
                if (child.geometry && !child.geometry.boundingSphere) {
                    child.geometry.computeBoundingSphere();
                }
            }
        });
        
        clone.visible = false;
        pool.available.push(clone);
        return clone;
    }

    /**
     * @param {string} key 
     * @returns {THREE.Object3D|null}
     */
    get(key) {
        const pool = this.pools.get(key);
        if (!pool) {
            console.warn(`Pool ${key} not found`);
            return null;
        }

        let obj;
        if (pool.available.length > 0) {
            obj = pool.available.pop();
        } else {
            obj = this.expandPool(key); // expand if empty
        }

        obj.visible = true;
        pool.inUse.push(obj);
        return obj;
    }

    /**
     * Return an object back to its pool
     * @param {string} key 
     * @param {THREE.Object3D} obj 
     */
    release(key, obj) {
        const pool = this.pools.get(key);
        if (!pool) return;

        const idx = pool.inUse.indexOf(obj);
        if (idx !== -1) {
            pool.inUse.splice(idx, 1);
        }
        
        obj.visible = false;
        if (obj.parent) {
            obj.parent.remove(obj);
        }
        
        pool.available.push(obj);
    }
    
    releaseAll(key) {
        const pool = this.pools.get(key);
        if (!pool) return;
        
        while(pool.inUse.length > 0) {
            const obj = pool.inUse.pop();
            obj.visible = false;
            if (obj.parent) {
                obj.parent.remove(obj);
            }
            pool.available.push(obj);
        }
    }
}

// Global instance
export const poolManager = new ObjectPool();
