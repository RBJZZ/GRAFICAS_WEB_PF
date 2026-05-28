// Variables globales
window.playerColor = '#FF4500'; 
window.isGameRunning = false;
window.playerName = localStorage.getItem('pixelFrenzyPlayerName') || 'Invitado';

// --- 1. FACEBOOK OAUTH ---
window.fbAsyncInit = function() {
    FB.init({
        appId      : '2434850203653669', // EL APP ID DE TU CAPTURA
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

// --- 2. API DE RANKINGS Y BASE DE DATOS ---
window.loadRankings = async function(mode = 'SUPERVIVENCIA') {
    try {
        // Ahora enviamos el filtro "mode" a la API
        const response = await fetch(`/api/rankings?mode=${mode}`);
        const data = await response.json();
        const list = document.querySelector('.scores-list');
        list.innerHTML = '';
        
        if (data.length === 0) {
            list.innerHTML = `<li style="text-align:center; font-size: 0.7rem;">Aún no hay puntajes para ${mode}.</li>`;
            return;
        }

        data.forEach((row, index) => {
            const suffix = mode === 'SUPERVIVENCIA' ? 'pts' : 'pts';
            
            // Solución Visual: Usamos Flexbox, limitamos el ancho del nombre y cortamos el texto excedente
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
        await fetch('/api/rankings', {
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

// --- 3. CÓDIGO ORIGINAL DE UI Y AUDIO ---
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
        
        // ACTUALIZAR RANKINGS AL ENTRAR A LA PANTALLA
        if (screenId === 'scores-screen') {
            window.loadRankings();
        }
    }

    // Iniciar o pausar el motor 3D
    if (screenId === 'game-screen') {
        window.isGameRunning = true;
        if (window.audioManager && window.audioManager.resumeBGM) window.audioManager.resumeBGM();
        if (window.initMultiplayerGame) window.initMultiplayerGame();
    } else if (screenId === 'exercises-screen') {
        if (window.initExercises) window.initExercises();
    } else if (screenId === 'pause-screen') {
        window.isGameRunning = false;
        if (window.audioManager && window.audioManager.pauseBGM) window.audioManager.pauseBGM();
    } else if (screenId === 'menu-screen') {
        // Solo al volver al menú principal detener el juego y poner música de menú
        window.isGameRunning = false;
        if (window.audioManager && window.audioManager.playBGM) {
            window.audioManager.playBGM('./assets/sound/new/PixelFrenzy.ogg');
        }
        
        // Mostrar nombre si ya se había logueado antes
        const savedName = localStorage.getItem('pixelFrenzyPlayerName');
        const btn = document.getElementById('fb-login-btn');
        if(savedName && btn) {
            btn.innerText = `👤 ${savedName}`;
        }
    }
};

// Calidad
const qualities = ['Baja', 'Media', 'Alta', 'Ultra'];
let currentQualityIndex = 2; 
window.changeQuality = function(direction) {
    currentQualityIndex += direction;
    if (currentQualityIndex < 0) currentQualityIndex = qualities.length - 1;
    if (currentQualityIndex >= qualities.length) currentQualityIndex = 0;
    document.getElementById('quality-display').innerText = qualities[currentQualityIndex];
    clickSound();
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
    window.playerColor = colorHex; // Guardamos el color para Three.js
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
};