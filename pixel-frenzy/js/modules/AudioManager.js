export class AudioManager {
    constructor() {
        this.ctx = null;
        this.bgmAudio = null;
        this.currentBGM = null;
    }

    init() {
        // We reuse the window.audioCtx if it was created in main.js
        if (!this.ctx) {
            if (window.audioCtx) {
                this.ctx = window.audioCtx;
            } else {
                this.ctx = new (window.AudioContext || window.webkitAudioContext)();
                window.audioCtx = this.ctx; // export for main.js if needed
            }
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    playSound(freq, type, duration, volume = 0.08) {
        if (!this.ctx) this.init();
        try {
            if (this.ctx.state === 'suspended') this.ctx.resume();
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = type;
            osc.frequency.value = freq;
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            gain.gain.setValueAtTime(volume, this.ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.00001, this.ctx.currentTime + duration);
            osc.start();
            osc.stop(this.ctx.currentTime + duration);
        } catch (e) {
            console.error("Audio error", e);
        }
    }

    playBGM(url) {
        if (!this.bgmAudio) {
            this.bgmAudio = new Audio();
            this.bgmAudio.loop = true;
            this.bgmAudio.volume = 0.4; // Volumen agradable de fondo
        }
        
        if (this.currentBGM === url) return;

        this.currentBGM = url;
        this.bgmAudio.src = url;
        this.bgmAudio.play().catch(e => console.warn("Audio autoplay blocked by browser policy", e));
    }

    stopBGM() {
        if (this.bgmAudio) {
            this.bgmAudio.pause();
            this.bgmAudio.currentTime = 0;
            this.currentBGM = null;
        }
    }

    pauseBGM() {
        if (this.bgmAudio) {
            this.bgmAudio.pause();
        }
    }

    resumeBGM() {
        if (this.bgmAudio && this.currentBGM) {
            this.bgmAudio.play().catch(e => console.warn("Audio resume blocked", e));
        }
    }
}

export const audioManager = new AudioManager();
window.audioManager = audioManager;
