// main.js - Thêm vào sau các import
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { CONFIG, SETTINGS } from './config.js';
import { state, updateScore } from './state.js';
import { Snake } from './Snake.js';
import { setupEnvironment } from './world.js';
import { spawnFood, spawnEnemyAI, checkCol } from './logic.js';

let composer, raycaster, mouse, plane;
let bgMusic;

// --- BIẾN CHO MINIMAP & LEADERBOARD ---
let minimapCanvas, minimapCtx;
const MAP_SIZE = 200; 
let leaderboardDiv, leaderboardList;
let lastLbUpdate = 0; // Biến đếm thời gian cập nhật leaderboard

function init() {
    state.scene = new THREE.Scene();
    // ... (Giữ nguyên code init cũ) ...
    state.camera = new THREE.PerspectiveCamera(60, window.innerWidth/window.innerHeight, 0.1, 1500);
    state.camera.position.set(0, 90, 80);
    state.renderer = new THREE.WebGLRenderer({ antialias: true });
    state.renderer.setSize(window.innerWidth, window.innerHeight);
    state.renderer.xr.enabled = false; 
    document.body.appendChild(state.renderer.domElement);

    composer = new EffectComposer(state.renderer);
    composer.addPass(new RenderPass(state.scene, state.camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.6, 0.4, 0.85);
    composer.addPass(bloom);

    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();
    plane = setupEnvironment();

    // Khởi tạo UI
    setupMinimap();
    setupLeaderboard(); // <--- GỌI HÀM NÀY

    window.addEventListener('mousemove', e => {
        mouse.x = (e.clientX/window.innerWidth)*2-1;
        mouse.y = -(e.clientY/window.innerHeight)*2+1;
    });
    window.addEventListener('resize', () => {
        state.camera.aspect = window.innerWidth/window.innerHeight;
        state.camera.updateProjectionMatrix();
        state.renderer.setSize(window.innerWidth, window.innerHeight);
        composer.setSize(window.innerWidth, window.innerHeight);
    });

    const listener = new THREE.AudioListener();
    state.camera.add(listener);
    bgMusic = new THREE.Audio(listener);
    const audioLoader = new THREE.AudioLoader();
    audioLoader.load('assets/audio/music.mp3', function(buffer) {
        bgMusic.setBuffer(buffer);
        bgMusic.setLoop(true);
        bgMusic.setVolume(0.5);
    });

    state.renderer.setAnimationLoop(render);
}

// --- HÀM TẠO LEADERBOARD ---
function setupLeaderboard() {
   // 1. Inject CSS cho nội dung bảng xếp hạng (Không còn position: absolute nữa)
   const style = document.createElement('style');
   style.innerHTML = `
       #leaderboard-container {
           /* Bỏ position absolute đi để nó nằm gọn trong hộp cha */
           background: rgba(0, 0, 0, 0.6);
           padding: 10px;
           border-radius: 8px;
           font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
           color: #ddd;
           pointer-events: none;
           width: 100%; /* Chiếm hết chiều rộng hộp cha */
           box-sizing: border-box;
       }
       #leaderboard-title {
           text-align: center; font-weight: bold; font-size: 16px;
           margin-bottom: 8px; color: #fff; text-shadow: 0 0 5px #fff;
       }
       .lb-row {
           display: flex; justify-content: space-between;
           font-size: 13px; margin-bottom: 3px; padding: 2px 5px; border-radius: 4px;
       }
       .lb-rank { width: 25px; font-weight: bold; }
       .lb-name { flex-grow: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100px; }
       .lb-score { width: 50px; text-align: right; }
       .lb-row.me { color: #00ff00; font-weight: bold; background: rgba(0, 255, 0, 0.1); }
       .lb-row.top1 { color: #ffaa00; } .lb-row.top2 { color: #aaaaaa; } .lb-row.top3 { color: #cd7f32; }
   `;
   document.head.appendChild(style);

   // 2. Tạo khung Leaderboard
   leaderboardDiv = document.createElement('div');
   leaderboardDiv.id = 'leaderboard-container';
   leaderboardDiv.innerHTML = `
       <div id="leaderboard-title">Leaderboard</div>
       <div id="leaderboard-list"></div>
   `;

   // 3. Gắn vào "Hộp" panel góc phải (prepend để nó nằm trên các nút)
   const panel = document.getElementById('top-right-panel');
   if (panel) {
       panel.prepend(leaderboardDiv); // Dùng prepend để chèn lên đầu (trên nút camera)
   } else {
       // Fallback nếu quên sửa HTML
       leaderboardDiv.style.position = 'absolute';
       leaderboardDiv.style.top = '20px';
       leaderboardDiv.style.right = '20px';
       document.body.appendChild(leaderboardDiv);
   }
   
   leaderboardList = leaderboardDiv.querySelector('#leaderboard-list');
}

// --- HÀM CẬP NHẬT DỮ LIỆU LEADERBOARD ---
function updateLeaderboard() {
    if (state.gameStatus !== 'PLAYING' || !state.player) return;

    // Chỉ cập nhật mỗi 500ms để đỡ lag
    const now = Date.now();
    if (now - lastLbUpdate < 500) return;
    lastLbUpdate = now;

    // 1. Gom tất cả rắn đang sống
    const allSnakes = [];
    if (state.player.alive) {
        state.player.name = "YOU"; // Đảm bảo tên hiển thị
        allSnakes.push(state.player);
    }
    state.enemies.forEach(e => {
        if (e.alive) allSnakes.push(e);
    });

    // 2. Sắp xếp theo điểm (score)
    // Lưu ý: Player dùng state.score, AI dùng e.currentScore (được tính toán giả lập hoặc track theo food)
    allSnakes.sort((a, b) => b.currentScore - a.currentScore);

    // 3. Lấy Top 10
    const top10 = allSnakes.slice(0, 10);

    // 4. Render HTML
    let html = '';
    top10.forEach((s, index) => {
        const rank = index + 1;
        let rowClass = 'lb-row';
        if (s === state.player) rowClass += ' me';
        if (rank === 1) rowClass += ' top1';
        else if (rank === 2) rowClass += ' top2';
        else if (rank === 3) rowClass += ' top3';

        html += `
            <div class="${rowClass}">
                <span class="lb-rank">#${rank}</span>
                <span class="lb-name">${s.name}</span>
                <span class="lb-score">${Math.floor(s.currentScore)}</span>
            </div>
        `;
    });
    leaderboardList.innerHTML = html;
}

// --- GIỮ NGUYÊN CODE setupMinimap & drawMinimap CŨ CỦA BẠN ---
function setupMinimap() {
    const style = document.createElement('style');
    style.innerHTML = `
        #minimap {
            position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%);
            width: ${MAP_SIZE}px; height: ${MAP_SIZE}px; background: rgba(0, 10, 20, 0.8); 
            border: 2px solid #00ffff; border-radius: 4px; box-shadow: 0 0 20px rgba(0, 255, 255, 0.2);
            z-index: 9999; pointer-events: none; display: none;
        }
    `;
    document.head.appendChild(style);
    minimapCanvas = document.createElement('canvas');
    minimapCanvas.id = 'minimap'; minimapCanvas.width = MAP_SIZE; minimapCanvas.height = MAP_SIZE;
    document.body.appendChild(minimapCanvas); minimapCtx = minimapCanvas.getContext('2d');
    const scoreVal = document.getElementById('score-val');
    if (scoreVal && scoreVal.parentElement) { scoreVal.parentElement.style.position = ''; scoreVal.parentElement.style.top = ''; scoreVal.parentElement.style.left = ''; }
}

function drawMinimap() {
    // (Giữ nguyên nội dung hàm này như code bạn gửi)
    if (!minimapCtx || !state.player) return;
    minimapCtx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
    minimapCtx.strokeStyle = 'rgba(0, 255, 255, 0.1)'; minimapCtx.lineWidth = 1;
    minimapCtx.beginPath(); minimapCtx.moveTo(MAP_SIZE/2, 0); minimapCtx.lineTo(MAP_SIZE/2, MAP_SIZE);
    minimapCtx.moveTo(0, MAP_SIZE/2); minimapCtx.lineTo(MAP_SIZE, MAP_SIZE/2); minimapCtx.stroke();
    const arenaLimit = CONFIG.ARENA_SIZE / 2;
    const mapPos = (x, z) => {
        const nx = (x + arenaLimit) / CONFIG.ARENA_SIZE;
        const ny = (z + arenaLimit) / CONFIG.ARENA_SIZE;
        return { x: Math.max(0, Math.min(MAP_SIZE, nx * MAP_SIZE)), y: Math.max(0, Math.min(MAP_SIZE, ny * MAP_SIZE)) };
    };
    minimapCtx.fillStyle = 'rgba(200, 200, 200, 0.5)';
    for (let f of state.foods) { const p = mapPos(f.position.x, f.position.z); minimapCtx.beginPath(); minimapCtx.fillRect(p.x-1, p.y-1, 2, 2); minimapCtx.fill(); }
    minimapCtx.fillStyle = '#ff3333';
    for (let e of state.enemies) {
        if (!e.alive) continue;
        const p = mapPos(e.head.position.x, e.head.position.z);
        const size = Math.max(3, e.snakeScale * 2);
        minimapCtx.beginPath(); minimapCtx.arc(p.x, p.y, size, 0, Math.PI*2); minimapCtx.fill();
    }
    if (state.player.alive) {
        const p = mapPos(state.player.head.position.x, state.player.head.position.z);
        minimapCtx.fillStyle = 'rgba(0, 255, 255, 0.2)'; minimapCtx.beginPath(); minimapCtx.arc(p.x, p.y, 8, 0, Math.PI*2); minimapCtx.fill();
        minimapCtx.fillStyle = '#ffffff'; minimapCtx.beginPath(); minimapCtx.arc(p.x, p.y, 4, 0, Math.PI*2); minimapCtx.fill();
        const dir = state.player.dir; const arrowLen = 10;
        minimapCtx.strokeStyle = '#00ffff'; minimapCtx.lineWidth = 2; minimapCtx.beginPath();
        minimapCtx.moveTo(p.x, p.y); minimapCtx.lineTo(p.x + dir.x * arrowLen, p.y + dir.z * arrowLen); minimapCtx.stroke();
    }
}

function startGame() {
    if(!state.scene) return;
    if(state.player) { 
        state.scene.remove(state.player.head); 
        state.player.segments.forEach(s => state.scene.remove(s)); 
    }
    state.enemies.forEach(e => { 
        state.scene.remove(e.head); 
        e.segments.forEach(s => state.scene.remove(s)); 
    });
    
    state.enemies = []; 
    state.foods.forEach(f=>state.scene.remove(f)); 
    state.foods=[];

    updateScore(0);
    state.isActuallyBoosting = false;

    SETTINGS.color.getHSL(SETTINGS.hsl);
    // Truyền tên "YOU" vào constructor
    state.player = new Snake(SETTINGS.hsl, SETTINGS.skin, false, "YOU");

    state.gameStatus = 'PLAYING';
    
    // UI Updates
    if(minimapCanvas) minimapCanvas.style.display = 'block';
    if(leaderboardDiv) leaderboardDiv.style.display = 'block'; // HIỆN LEADERBOARD

    for(let i=0; i<CONFIG.AI_COUNT; i++) spawnEnemyAI();
    for(let i=0; i<400; i++) spawnFood();
}

function render() {
    if (state.gameStatus !== 'PLAYING') {
        if (minimapCanvas) minimapCanvas.style.display = 'none';
        if (leaderboardDiv) leaderboardDiv.style.display = 'none'; // ẨN LEADERBOARD
    }

    if (state.gameStatus === 'PLAYING' && state.player && state.player.alive) {
        raycaster.setFromCamera(mouse, state.camera);
        const hits = raycaster.intersectObject(plane);
        if (hits.length > 0) {
            const d = hits[0].point.sub(state.player.head.position);
            d.y = 0; d.normalize();
            state.player.targetDir.copy(d);
        }

        state.player.update();
        state.enemies.forEach(e => e.update());
        checkCol();

        drawMinimap();
        updateLeaderboard(); // <--- CẬP NHẬT LEADERBOARD

        if (state.player.alive) {
            const zoom = state.player.snakeScale; 
            
            if (state.cameraMode === 'TPP') {
                const t = state.player.head.position.clone();
                t.y = 80 + (zoom * 25); 
                t.z += 60 + (zoom * 20);
                if (state.isActuallyBoosting) {
                    t.x += (Math.random() - 0.5) * 1.5;
                    t.z += (Math.random() - 0.5) * 1.5;
                }
                state.camera.position.lerp(t, 0.1);
                state.camera.lookAt(state.player.head.position);
            } 
            else if (state.cameraMode === 'FPP') {
                const headPos = state.player.head.position.clone();
                const forward = state.player.dir.clone().normalize();
                
                const camOffset = forward.multiplyScalar(4.5 * zoom);
                const upOffset = new THREE.Vector3(0, 3.5 * zoom, 0); 
                
                const camPos = headPos.add(camOffset).add(upOffset);
                const lookTarget = camPos.clone().add(state.player.dir.clone().multiplyScalar(60));
                lookTarget.y = 0; 

                if (state.isActuallyBoosting) {
                    camPos.x += (Math.random() - 0.5) * 0.8;
                    camPos.y += (Math.random() - 0.5) * 0.8;
                    camPos.add(forward.multiplyScalar(-1.0)); 
                }
                state.camera.position.lerp(camPos, 0.3); 
                state.camera.lookAt(lookTarget);
            }
        }

        state.foods.forEach(f => { f.rotation.x+=0.02; f.rotation.y+=0.03; });
        if(state.envObjects.particles) state.envObjects.particles.rotation.y += 0.0005;
    }

    composer.render();
}

// ... (Giữ nguyên phần Event Listener phía dưới của file main.js)
document.querySelectorAll('.opt-btn').forEach(b => {
    b.addEventListener('click', (e) => {
        const p = e.target.parentElement;
        p.querySelectorAll('.opt-btn').forEach(x => x.classList.remove('selected'));
        e.target.classList.add('selected');
        if (e.target.dataset.skin) SETTINGS.skin = e.target.dataset.skin;
        if (e.target.dataset.theme) { document.body.className = `theme-${e.target.dataset.theme}`; }
    })
});
document.querySelectorAll('.color-dot').forEach(d => {
    d.addEventListener('click', (e) => {
        document.querySelectorAll('.color-dot').forEach(x => x.classList.remove('selected'));
        e.target.classList.add('selected');
        SETTINGS.color.setHex(parseInt(e.target.dataset.color));
        SETTINGS.color.getHSL(SETTINGS.hsl);
    });
});
document.getElementById('start-btn').addEventListener('click', () => {
    document.getElementById('start-screen').style.display = 'none';
    document.getElementById('game-ui').style.display = 'block';
    if (bgMusic && !bgMusic.isPlaying && bgMusic.buffer) bgMusic.play();
    startGame();
});
document.getElementById('restart-btn').addEventListener('click', () => location.reload());
const boost = (on) => { state.isBoosting = on; document.getElementById('boost-btn').classList.toggle('active', on); }
const bBtn = document.getElementById('boost-btn');
bBtn.addEventListener('mousedown', ()=>boost(true));
bBtn.addEventListener('mouseup', ()=>boost(false));
bBtn.addEventListener('touchstart', (e)=>{e.preventDefault(); boost(true)});
bBtn.addEventListener('touchend', (e)=>{e.preventDefault(); boost(false)});
window.addEventListener('keydown', e=>{if(e.code==='Space') boost(true)});
window.addEventListener('keyup', e=>{if(e.code==='Space') boost(false)});
const setCameraMode = (mode) => {
    state.cameraMode = mode;
    document.getElementById('btn-tpp').classList.toggle('active', mode === 'TPP');
    document.getElementById('btn-fpp').classList.toggle('active', mode === 'FPP');
};
document.getElementById('btn-tpp').addEventListener('click', () => setCameraMode('TPP'));
document.getElementById('btn-fpp').addEventListener('click', () => setCameraMode('FPP'));
window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyV') { setCameraMode(state.cameraMode === 'TPP' ? 'FPP' : 'TPP'); }
});

init();