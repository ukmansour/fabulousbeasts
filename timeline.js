// Firebase 인증 추가
import { auth } from './firebase-config.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// ===== 전역 상태 =====
let currentCols = 10;
let colors = [];
let episodes = [];
let characters = [];
let currentEditingEpisode = null;
let currentUser = null;
let isAdmin = false;

// ===== 권한 확인 =====
onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    isAdmin = false;
    
    const userInfo = document.getElementById('user-info');
    
    if (user) {
        // 마스터 관리자 체크
        if (user.email === "hodu@youshouyan.wiki") {
            isAdmin = true;
        } else {
            // D1에서 권한 확인
            try {
                const res = await fetch(`/api/user/${user.uid}`);
                if (res.ok) {
                    const userData = await res.json();
                    if (userData.role === 'admin') {
                        isAdmin = true;
                    }
                }
            } catch (e) {
                console.error('권한 확인 실패:', e);
            }
        }
        
        if (userInfo) {
            userInfo.innerHTML = `
                ${isAdmin ? '<span style="color:white; font-size:12px; background:red; padding:2px 8px; border-radius:3px; margin-right:8px;">관리자</span>' : ''}
                <span style="color:white; font-size:12px;">${user.displayName || user.email.split('@')[0]}님</span>
                <a href="#" id="logout-btn" style="color:white; font-size:12px; margin-left:10px; text-decoration:none;">로그아웃</a>
            `;
            document.getElementById('logout-btn').onclick = (e) => {
                e.preventDefault();
                if (confirm("로그아웃하시겠습니까?")) {
                    auth.signOut().then(() => location.reload());
                }
            };
        }
    } else {
        if (userInfo) {
            userInfo.innerHTML = '<a href="auth.html" style="color:white; text-decoration:none; font-size:12px;">로그인</a>';
        }
    }
    
    // 관리자 여부에 따라 UI 업데이트
    updateAdminUI();
});

function updateAdminUI() {
    const colorAddForm = document.getElementById('color-add-form');
    const contentSection = document.getElementById('content-edit-section');
    
    if (isAdmin) {
        if (colorAddForm) colorAddForm.style.display = 'flex';
        if (contentSection) {
            contentSection.innerHTML = `
                <h2 class="section-title">세계관 설명</h2>
                <div class="content-editor">
                    <textarea id="timeline-content" placeholder="여기에 세계관 설명을 작성하세요..."></textarea>
                    <button id="save-content-btn">저장</button>
                </div>
            `;
            // 저장 버튼 이벤트 재등록
            document.getElementById('save-content-btn').addEventListener('click', async () => {
                const content = document.getElementById('timeline-content').value;
                const success = await saveTimelineContent(content);
                if (success) {
                    alert('저장되었습니다!');
                } else {
                    alert('저장 실패');
                }
            });
            // 콘텐츠 로드
            loadTimelineContent();
        }
    } else {
        if (colorAddForm) colorAddForm.style.display = 'none';
        if (contentSection) contentSection.style.display = 'none';
    }
}

// ===== 초기화 =====
(async () => {
    await loadColors();
    await loadCharacters();
    await loadEpisodes();
    renderMangaGrid();
    renderAnimeGrid();
    renderColorList();
    loadTimelineContent();
    initEventListeners();
})();

// ===== API 호출 =====
async function loadColors() {
    try {
        const res = await fetch('/api/timeline/colors');
        if (res.ok) {
            colors = await res.json();
        }
    } catch (e) {
        console.error('색상 로드 실패:', e);
    }
}

async function loadEpisodes() {
    try {
        const res = await fetch('/api/timeline/episodes');
        if (res.ok) {
            episodes = await res.json();
        }
    } catch (e) {
        console.error('에피소드 로드 실패:', e);
    }
}

async function loadCharacters() {
    try {
        const res = await fetch('/api/characters/list');
        if (res.ok) {
            characters = await res.json();
        }
    } catch (e) {
        console.error('캐릭터 로드 실패:', e);
    }
}

async function saveEpisode(episodeData) {
    try {
        const res = await fetch('/api/timeline/episodes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(episodeData)
        });
        if (res.ok) {
            await loadEpisodes();
            return true;
        }
    } catch (e) {
        console.error('에피소드 저장 실패:', e);
    }
    return false;
}

async function saveColor(name, hex) {
    try {
        const res = await fetch('/api/timeline/colors', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, hex })
        });
        if (res.ok) {
            await loadColors();
            return true;
        }
    } catch (e) {
        console.error('색상 저장 실패:', e);
    }
    return false;
}

async function deleteColor(name) {
    try {
        const res = await fetch(`/api/timeline/colors/${encodeURIComponent(name)}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            await loadColors();
            return true;
        }
    } catch (e) {
        console.error('색상 삭제 실패:', e);
    }
    return false;
}

async function loadTimelineContent() {
    try {
        const res = await fetch('/api/timeline/content');
        if (res.ok) {
            const data = await res.json();
            document.getElementById('timeline-content').value = data.content || '';
        }
    } catch (e) {
        console.error('콘텐츠 로드 실패:', e);
    }
}

async function saveTimelineContent(content) {
    try {
        const res = await fetch('/api/timeline/content', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content })
        });
        return res.ok;
    } catch (e) {
        console.error('콘텐츠 저장 실패:', e);
    }
    return false;
}

// ===== 만화 격자 렌더링 (100화씩 접기) =====
function renderMangaGrid() {
    const container = document.getElementById('manga-grid').parentElement;
    container.innerHTML = '<h2 class="section-title">만화</h2>';
    
    for (let group = 0; group < 13; group++) {
        const start = group * 100 + 1;
        const end = Math.min(start + 99, 1300);
        
        const groupDiv = document.createElement('div');
        groupDiv.className = 'episode-group collapsed';
        groupDiv.innerHTML = `
            <div class="episode-group-header">
                <span class="episode-group-title">${start}화 ~ ${end}화</span>
                <span class="episode-group-toggle">▼</span>
            </div>
            <div class="episode-grid" data-cols="${currentCols}"></div>
        `;
        
        const grid = groupDiv.querySelector('.episode-grid');
        for (let i = start; i <= end; i++) {
            const cell = createEpisodeCell('manga', i);
            grid.appendChild(cell);
        }
        
        // 접기/펼치기 이벤트
        groupDiv.querySelector('.episode-group-header').addEventListener('click', () => {
            groupDiv.classList.toggle('collapsed');
        });
        
        container.appendChild(groupDiv);
    }
}

// ===== 애니 격자 렌더링 (12화씩 접기) =====
function renderAnimeGrid() {
    const container = document.getElementById('anime-grid').parentElement;
    container.innerHTML = '<h2 class="section-title">애니메이션</h2>';
    
    for (let group = 0; group < 6; group++) {
        const start = group * 12 + 1;
        const end = Math.min(start + 11, 72);
        
        const groupDiv = document.createElement('div');
        groupDiv.className = 'episode-group collapsed';
        groupDiv.innerHTML = `
            <div class="episode-group-header">
                <span class="episode-group-title">${start}화 ~ ${end}화</span>
                <span class="episode-group-toggle">▼</span>
            </div>
            <div class="episode-grid" data-cols="${currentCols}"></div>
        `;
        
        const grid = groupDiv.querySelector('.episode-grid');
        for (let i = start; i <= end; i++) {
            const cell = createEpisodeCell('anime', i);
            grid.appendChild(cell);
        }
        
        // 접기/펼치기 이벤트
        groupDiv.querySelector('.episode-group-header').addEventListener('click', () => {
            groupDiv.classList.toggle('collapsed');
        });
        
        container.appendChild(groupDiv);
    }
}

// ===== 에피소드 셀 생성 =====
function createEpisodeCell(type, num) {
    const cell = document.createElement('div');
    cell.className = 'episode-cell';
    cell.textContent = num;
    cell.dataset.type = type;
    cell.dataset.num = num;
    
    const episodeData = episodes.find(ep => ep.type === type && ep.episode_num === num);
    if (episodeData) {
        cell.classList.add('has-data');
        
        // 색상 적용
        if (episodeData.color) {
            const color = colors.find(c => c.name === episodeData.color);
            if (color) {
                cell.style.backgroundColor = color.hex;
                // 밝은 색상이면 텍스트를 검은색으로
                const rgb = hexToRgb(color.hex);
                const brightness = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
                cell.style.color = brightness > 128 ? '#000' : '#fff';
            }
        }
    }
    
    cell.addEventListener('click', () => openEpisodeModal(type, num));
    
    return cell;
}

// ===== 에피소드 편집 모달 =====
function openEpisodeModal(type, num) {
    // 관리자 체크
    if (!isAdmin) {
        alert('에피소드 편집은 관리자만 가능합니다.');
        return;
    }
    
    currentEditingEpisode = { type, num };
    
    const modal = document.getElementById('episode-modal');
    const title = document.getElementById('modal-title');
    title.textContent = `${type === 'manga' ? '만화' : '애니'} ${num}화 편집`;
    
    // 기존 데이터 로드
    const episodeData = episodes.find(ep => ep.type === type && ep.episode_num === num) || {};
    
    // 색상 옵션 채우기
    const colorSelect = document.getElementById('episode-color');
    colorSelect.innerHTML = '<option value="">없음</option>';
    colors.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.name;
        opt.textContent = c.name;
        if (episodeData.color === c.name) opt.selected = true;
        colorSelect.appendChild(opt);
    });
    
    // 노트 채우기
    document.getElementById('episode-notes').value = episodeData.notes || '';
    
    // 캐릭터 옵션 채우기
    const mainSelect = document.getElementById('main-characters');
    const suppSelect = document.getElementById('supporting-characters');
    mainSelect.innerHTML = '';
    suppSelect.innerHTML = '';
    
    characters.forEach(ch => {
        const mainOpt = document.createElement('option');
        mainOpt.value = ch.id;
        mainOpt.textContent = ch.name_ko || ch.id;
        mainSelect.appendChild(mainOpt);
        
        const suppOpt = document.createElement('option');
        suppOpt.value = ch.id;
        suppOpt.textContent = ch.name_ko || ch.id;
        suppSelect.appendChild(suppOpt);
    });
    
    // 기존 선택된 캐릭터 표시
    if (episodeData.main_characters) {
        Array.from(mainSelect.options).forEach(opt => {
            if (episodeData.main_characters.includes(opt.value)) {
                opt.selected = true;
            }
        });
    }
    if (episodeData.supporting_characters) {
        Array.from(suppSelect.options).forEach(opt => {
            if (episodeData.supporting_characters.includes(opt.value)) {
                opt.selected = true;
            }
        });
    }
    
    modal.classList.add('active');
}

function closeModal() {
    document.getElementById('episode-modal').classList.remove('active');
    currentEditingEpisode = null;
}

async function saveCurrentEpisode() {
    if (!currentEditingEpisode) return;
    
    const color = document.getElementById('episode-color').value;
    const notes = document.getElementById('episode-notes').value;
    
    const mainSelect = document.getElementById('main-characters');
    const mainChars = Array.from(mainSelect.selectedOptions).map(opt => opt.value);
    
    const suppSelect = document.getElementById('supporting-characters');
    const suppChars = Array.from(suppSelect.selectedOptions).map(opt => opt.value);
    
    const episodeData = {
        type: currentEditingEpisode.type,
        episode_num: currentEditingEpisode.num,
        color,
        notes,
        main_characters: mainChars,
        supporting_characters: suppChars
    };
    
    const success = await saveEpisode(episodeData);
    if (success) {
        closeModal();
        // 그리드 다시 렌더링
        if (currentEditingEpisode.type === 'manga') {
            renderMangaGrid();
        } else {
            renderAnimeGrid();
        }
        alert('저장되었습니다!');
    } else {
        alert('저장 실패');
    }
}

// ===== 색상 목록 렌더링 =====
function renderColorList() {
    const list = document.getElementById('color-list');
    list.innerHTML = '';
    
    colors.forEach(c => {
        const item = document.createElement('div');
        item.className = 'color-item';
        item.innerHTML = `
            <div class="color-preview" style="background: ${c.hex};"></div>
            <span class="color-name">${c.name}</span>
            <button class="color-delete" data-name="${c.name}">삭제</button>
        `;
        list.appendChild(item);
    });
    
    // 삭제 버튼 이벤트
    list.querySelectorAll('.color-delete').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!isAdmin) {
                alert('색상 삭제는 관리자만 가능합니다.');
                return;
            }
            
            const name = btn.dataset.name;
            if (confirm(`"${name}" 색상을 삭제하시겠습니까?`)) {
                await deleteColor(name);
                renderColorList();
                renderMangaGrid();
                renderAnimeGrid();
            }
        });
    });
    
    // 모달 색상 옵션도 업데이트
    updateModalColorOptions();
}

function updateModalColorOptions() {
    const colorSelect = document.getElementById('episode-color');
    const currentValue = colorSelect.value;
    colorSelect.innerHTML = '<option value="">없음</option>';
    colors.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.name;
        opt.textContent = c.name;
        if (c.name === currentValue) opt.selected = true;
        colorSelect.appendChild(opt);
    });
}

// ===== 이벤트 리스너 =====
function initEventListeners() {
    // 줌 컨트롤
    document.querySelectorAll('.zoom-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const cols = parseInt(btn.dataset.cols);
            currentCols = cols;
            
            document.querySelectorAll('.zoom-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            document.querySelectorAll('.episode-grid').forEach(grid => {
                grid.dataset.cols = cols;
            });
        });
    });
    
    // 색상 추가
    document.getElementById('add-color-btn').addEventListener('click', async () => {
        if (!isAdmin) {
            alert('색상 추가는 관리자만 가능합니다. 로그인 후 이용해주세요.');
            return;
        }
        
        const name = document.getElementById('color-name').value.trim();
        const hex = document.getElementById('color-value').value;
        
        if (!name) {
            alert('색 이름을 입력하세요.');
            return;
        }
        
        const success = await saveColor(name, hex);
        if (success) {
            document.getElementById('color-name').value = '';
            document.getElementById('color-value').value = '#ff69b4';
            renderColorList();
            alert('색상이 추가되었습니다!');
        } else {
            alert('색상 추가 실패');
        }
    });
    
    // 모달 닫기
    document.querySelector('.modal-close').addEventListener('click', closeModal);
    document.getElementById('episode-modal').addEventListener('click', (e) => {
        if (e.target.id === 'episode-modal') {
            closeModal();
        }
    });
    
    // 에피소드 저장
    document.getElementById('save-episode-btn').addEventListener('click', saveCurrentEpisode);
}

// ===== 유틸리티 =====
function hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
    } : { r: 255, g: 255, b: 255 };
}
