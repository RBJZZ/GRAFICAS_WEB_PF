window.playerColor = '#FF4500'; 
window.isGameRunning = false;
window.playerName = localStorage.getItem('pixelFrenzyPlayerName') || 'Invitado';

// --- FACEBOOK OAUTH ---
window.fbAsyncInit = function() {
    FB.init({
        appId      : '2434850203653669',
        cookie     : true,
        xfbml      : true,
        version    : 'v19.0'
    });
};

(function(d, s, id){
    var js, fjs = d.getElementsByTagName(s)[0];
    if (d.getElementById(id)) {return;}
    js = d.createElement(s); js.id = id;
    js.src = "https://connect.facebook.net/es_LA/sdk.js";
    fjs.parentNode.insertBefore(js, fjs);
}(document, 'script', 'facebook-jssdk'));

window.loginFacebook = function() {
    if (typeof FB === 'undefined') {
        alert("El SDK de Facebook aún está cargando.");
        return;
    }
    FB.login(function(response) {
        if (response.authResponse) {
            FB.api('/me', function(data) {
                window.playerName = data.name;
                localStorage.setItem('pixelFrenzyPlayerName', data.name);
                const btn = document.getElementById('fb-login-btn');
                if(btn) btn.innerText = `👤 ${data.name}`;
            });
        }
    }, {scope: 'public_profile'});
};


window.loadRankings = async function(mode = 'SUPERVIVENCIA') {
    try {
        const response = await fetch(`http://localhost:4000/api/rankings?mode=${mode}`);
        const data = await response.json();
        const list = document.querySelector('.scores-list');
        list.innerHTML = '';
        
        if (data.length === 0) {
            list.innerHTML = `<li style="text-align:center; font-size: 0.7rem;">Aún no hay puntajes para ${mode}.</li>`;
            return;
        }

        data.forEach((row, index) => {
            const suffix = mode === 'SUPERVIVENCIA' ? 'pts' : 'pts';
            list.innerHTML += `
            <li style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; font-size: 0.8rem; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 5px;">
                <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 65%; text-align: left;">
                    ${index + 1}. ${row.PlayerName}
                </span> 
                <span style="color: #FFD700; white-space: nowrap;">
                    ${row.Score} ${suffix}
                </span>
            </li>`;
        });
    } catch (e) {
        console.error("Error cargando rankings:", e);
    }
};

window.saveScore = async function(score, mode) {
    if (score <= 0) return; 
    try {
        await fetch('http://localhost:4000/api/rankings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                playerName: window.playerName,
                score: score,
                gameMode: mode
            })
        });
        console.log("Puntaje guardado exitosamente en SQL Server.");
    } catch (e) {
        console.error("Error guardando puntaje:", e);
    }
};


window.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playSound(frequency, type, duration) {
    if(window.audioCtx.state === 'suspended') window.audioCtx.resume(); 
    const oscillator = window.audioCtx.createOscillator();
    const gainNode = window.audioCtx.createGain();
    oscillator.type = type; 
    oscillator.frequency.value = frequency;
    oscillator.connect(gainNode);
    gainNode.connect(window.audioCtx.destination);
    oscillator.start();
    gainNode.gain.setValueAtTime(0.1, window.audioCtx.currentTime); 
    gainNode.gain.exponentialRampToValueAtTime(0.00001, window.audioCtx.currentTime + duration);
    oscillator.stop(window.audioCtx.currentTime + duration);
}
const hoverSound = () => playSound(440, 'sine', 0.1); 
const clickSound = () => playSound(800, 'square', 0.15); 

// Manejo de pantallas
window.showScreen = function(screenId) {
    clickSound();
    const screens = document.querySelectorAll('.screen');
    screens.forEach(screen => {
        screen.classList.remove('active');
        screen.classList.add('hidden');
    });

    const targetScreen = document.getElementById(screenId);
    if (targetScreen) {
        targetScreen.classList.remove('hidden');
        targetScreen.classList.add('active');
        
        if (screenId === 'scores-screen') {
            window.loadRankings();
        }
    }

    if (screenId === 'game-screen') {
        window.isGameRunning = true;
        if (window.audioManager && window.audioManager.resumeBGM) window.audioManager.resumeBGM();
        if (window.initMultiplayerGame) window.initMultiplayerGame();
    } else if (screenId === 'pause-screen') {
        window.isGameRunning = false;
        if (window.audioManager && window.audioManager.pauseBGM) window.audioManager.pauseBGM();
    } else if (screenId === 'menu-screen') {
        window.isGameRunning = false;
        if (window.audioManager && window.audioManager.playBGM) {
            window.audioManager.playBGM('./assets/sound/new/PixelFrenzy.ogg');
        }
        
        // Mostrar nombre si ya se había logueado antes
        const savedName = localStorage.getItem('pixelFrenzyPlayerName');
        const btn = document.getElementById('fb-login-btn');
        if(savedName && btn && savedName !== 'Invitado') {
            btn.innerText = `👤 ${savedName}`;
        }
    }
};

// Calidad

const qualities = ['Baja', 'Media', 'Alta', 'Ultra'];  // ← faltaba
let currentQualityIndex = 2;                 

const qualitySettings = {
    'Baja':  { pixelRatio: 0.5 },
    'Media': { pixelRatio: 1.0 },
    'Alta':  { pixelRatio: 1.5 },
    'Ultra': { pixelRatio: window.devicePixelRatio }
};

window.changeQuality = function(direction) {
    currentQualityIndex += direction;
    if (currentQualityIndex < 0) currentQualityIndex = qualities.length - 1;
    if (currentQualityIndex >= qualities.length) currentQualityIndex = 0;

    const name = qualities[currentQualityIndex];
    document.getElementById('quality-display').innerText = name;

    if (window.gameRenderer) {
        window.gameRenderer.setPixelRatio(qualitySettings[name].pixelRatio);
    }
    clickSound();
}

window.updateBGMVolume = function(value) {
    if (window.audioManager && window.audioManager.bgmAudio) {
        window.audioManager.bgmAudio.volume = value / 100;
    }
};

window.updateSFXVolume = function(value) {
    window._sfxVolume = value / 100;
};

// Temas
const themes = [
    { id: 'theme-neon', name: 'NEON' },
    { id: 'theme-vibrant', name: 'VIBRANT' },
    { id: 'theme-fantasy', name: 'FANTASY' },
    { id: 'theme-gothic', name: 'GOTHIC' }
];
let currentThemeIndex = 0;
window.changeThemeCarousel = function(direction) {
    currentThemeIndex += direction;
    if (currentThemeIndex < 0) currentThemeIndex = themes.length - 1;
    if (currentThemeIndex >= themes.length) currentThemeIndex = 0;
    document.getElementById('theme-display').innerText = themes[currentThemeIndex].name;
    document.body.classList.remove('theme-neon', 'theme-vibrant', 'theme-fantasy', 'theme-gothic');
    if (themes[currentThemeIndex].id !== 'theme-neon') {
        document.body.classList.add(themes[currentThemeIndex].id);
    }
    clickSound();
};

// Avatar
window.selectAvatar = function(cardElement, colorHex) {
    clickSound();
    const cards = document.querySelectorAll('.avatar-card');
    cards.forEach(card => card.classList.remove('selected'));
    cardElement.classList.add('selected');
    
    const avatarValue = colorHex || cardElement.getAttribute('data-model');
    window.playerColor = avatarValue; 
    
    localStorage.setItem('pixelFrenzyAvatar', avatarValue);
};

// Modos de juego
const modes = ['SUPERVIVENCIA', 'FIEBRE DE PUNTOS'];
let currentModeIndex = 0;
window.changeMode = function(direction) {
    currentModeIndex += direction;
    if (currentModeIndex < 0) currentModeIndex = modes.length - 1;
    if (currentModeIndex >= modes.length) currentModeIndex = 0;
    document.getElementById('mode-display').innerText = modes[currentModeIndex];
    clickSound();
};

// Dificultad
const difficulties = ['NORMAL', 'HARDCORE'];
let currentDifficultyIndex = 0;
window.changeDifficulty = function(direction) {
    currentDifficultyIndex += direction;
    if (currentDifficultyIndex < 0) currentDifficultyIndex = difficulties.length - 1;
    if (currentDifficultyIndex >= difficulties.length) currentDifficultyIndex = 0;
    document.getElementById('difficulty-display').innerText = difficulties[currentDifficultyIndex];
    clickSound();
};

// Escenarios
const stages = [
    { name: 'NEON CITY', bgColor: '#4B0082' }, 
    { name: 'VOXEL FOREST', bgColor: '#145A32' }, 
    { name: 'GLACIAR', bgColor: '#1B4F72' }  
];
let currentStageIndex = 0;
window.changeStage = function(direction) {
    currentStageIndex += direction;
    if (currentStageIndex < 0) currentStageIndex = stages.length - 1;
    if (currentStageIndex >= stages.length) currentStageIndex = 0;
    document.getElementById('stage-display').innerText = stages[currentStageIndex].name;
    document.body.style.backgroundColor = stages[currentStageIndex].bgColor;
    clickSound();

    sessionStorage.setItem('pixelFrenzyStageIndex', currentStageIndex);
};


window.updateGuestName = function(inputValue) {
    if (inputValue && inputValue.trim() !== '') {
        window.playerName = inputValue.trim();
        localStorage.setItem('pixelFrenzyPlayerName', window.playerName);
        console.log(`Nombre de invitado guardado: ${window.playerName}`);
    }
};


window.addEventListener('DOMContentLoaded', () => {
    // Cargar último personaje (LocalStorage)
    const savedAvatar = localStorage.getItem('pixelFrenzyAvatar');
    if (savedAvatar) {
        window.playerColor = savedAvatar;

        document.querySelectorAll('.avatar-card').forEach(card => {
            const isModel = card.getAttribute('data-model') === savedAvatar;
            const isColor = card.getAttribute('onclick') && card.getAttribute('onclick').includes(savedAvatar);
            if (isModel || isColor) {
                document.querySelectorAll('.avatar-card').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
            }
        });
    }


    const savedStageIndex = sessionStorage.getItem('pixelFrenzyStageIndex');
    if (savedStageIndex !== null) {
        currentStageIndex = parseInt(savedStageIndex);
        const stageDisplay = document.getElementById('stage-display');
        if (stageDisplay) stageDisplay.innerText = stages[currentStageIndex].name;
        document.body.style.backgroundColor = stages[currentStageIndex].bgColor;
    }


    const savedName = localStorage.getItem('pixelFrenzyPlayerName');
    if (savedName) {
        window.playerName = savedName;
        const guestInput = document.getElementById('guest-name-input');
        if (guestInput) guestInput.value = savedName;
    }
});