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
    const editTimelineBtn = document.getElementById('edit-timeline-btn');
    
    if (isAdmin) {
        if (colorAddForm) colorAddForm.style.display = 'flex';
        if (editTimelineBtn) {
            editTimelineBtn.style.display = 'inline-block';
            // 편집 버튼 클릭 이벤트
            editTimelineBtn.onclick = enterTimelineEditMode;
        }
    } else {
        if (colorAddForm) colorAddForm.style.display = 'none';
        if (editTimelineBtn) editTimelineBtn.style.display = 'none';
    }
    
    // 저장/취소 버튼 이벤트
    const saveBtn = document.getElementById('save-timeline-doc-btn');
    const cancelBtn = document.getElementById('cancel-timeline-edit-btn');
    if (saveBtn) saveBtn.onclick = saveTimelineDocument;
    if (cancelBtn) cancelBtn.onclick = exitTimelineEditMode;
    
    // 툴바 버튼 이벤트
    initTimelineToolbar();
}

// ===== 초기화 =====
(async () => {
    await loadColors();
    await loadCharacters();
    await loadEpisodes();
    await loadTimelineDocument();
    renderMangaGrid();
    renderAnimeGrid();
    renderColorList();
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

async function loadTimelineDocument() {
    try {
        const res = await fetch('/api/wiki/타임라인');
        if (res.ok) {
            const data = await res.json();
            renderTimelineDocument(data.content || '');
        } else {
            renderTimelineDocument('');
        }
    } catch (e) {
        console.error('타임라인 문서 로드 실패:', e);
        renderTimelineDocument('');
    }
}

function renderTimelineDocument(markdown) {
    const contentArea = document.getElementById('timeline-document-view');
    
    if (!markdown) {
        contentArea.innerHTML = '<p style="color: #999; text-align: center; padding: 3rem;">아직 작성된 내용이 없습니다. 편집 버튼을 눌러 문서를 작성해보세요!</p>';
        return;
    }
    
    // 간단한 Markdown 렌더링 (detail.js와 동일한 로직 사용)
    let html = markdown;
    
    // 제목
    html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');
    
    // 굵게/기울임
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
    
    // 링크
    html = html.replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" target="_blank">$1</a>');
    
    // 이미지
    html = html.replace(/!\[(.+?)\]\((.+?)\)/g, '<img src="$2" alt="$1" style="max-width:100%;height:auto;">');
    
    // 목록
    html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');
    
    // 구분선
    html = html.replace(/^---$/gm, '<hr>');
    
    // 줄바꿈
    html = html.replace(/\n\n/g, '</p><p>');
    html = '<p>' + html + '</p>';
    
    contentArea.innerHTML = html;
}

// 타임라인 문서 편집 모드 진입
function enterTimelineEditMode() {
    if (!isAdmin) {
        alert('편집 권한이 없습니다.');
        return;
    }
    
    const viewMode = document.getElementById('timeline-document-view');
    const editMode = document.getElementById('timeline-document-edit');
    const editBtn = document.getElementById('edit-timeline-btn');
    const editor = document.getElementById('timeline-document-editor');
    
    // 현재 markdown 가져오기
    fetch('/api/wiki/타임라인')
        .then(res => res.ok ? res.json() : { content: '' })
        .then(data => {
            editor.value = data.content || '';
        })
        .catch(() => {
            editor.value = '';
        });
    
    viewMode.style.display = 'none';
    editMode.style.display = 'block';
    editBtn.style.display = 'none';
}

// 타임라인 문서 편집 모드 종료
function exitTimelineEditMode() {
    const viewMode = document.getElementById('timeline-document-view');
    const editMode = document.getElementById('timeline-document-edit');
    const editBtn = document.getElementById('edit-timeline-btn');
    
    viewMode.style.display = 'block';
    editMode.style.display = 'none';
    if (isAdmin) {
        editBtn.style.display = 'inline-block';
    }
}

// 타임라인 문서 저장
async function saveTimelineDocument() {
    if (!isAdmin) {
        alert('편집 권한이 없습니다.');
        return;
    }
    
    const editor = document.getElementById('timeline-document-editor');
    const content = editor.value;
    
    try {
        const res = await fetch('/api/wiki/타임라인', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content })
        });
        
        if (res.ok) {
            alert('저장되었습니다!');
            renderTimelineDocument(content);
            exitTimelineEditMode();
        } else {
            alert('저장 실패');
        }
    } catch (e) {
        console.error('저장 실패:', e);
        alert('저장 중 오류가 발생했습니다.');
    }
}

// 타임라인 툴바 초기화
function initTimelineToolbar() {
    const toolbarBtns = document.querySelectorAll('#timeline-document-edit .toolbar-btn');
    const editor = document.getElementById('timeline-document-editor');
    
    toolbarBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const insert = btn.dataset.insert;
            const wrap = btn.dataset.wrap;
            
            const start = editor.selectionStart;
            const end = editor.selectionEnd;
            const text = editor.value;
            const selectedText = text.substring(start, end);
            
            if (wrap) {
                // 텍스트 감싸기
                const newText = text.substring(0, start) + wrap + selectedText + wrap + text.substring(end);
                editor.value = newText;
                editor.selectionStart = start + wrap.length;
                editor.selectionEnd = end + wrap.length;
            } else if (insert) {
                // 텍스트 삽입
                const newText = text.substring(0, start) + insert + text.substring(end);
                editor.value = newText;
                editor.selectionStart = editor.selectionEnd = start + insert.length;
            }
            
            editor.focus();
        });
    });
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
    
    // 셀 클릭: 에피소드 페이지 또는 색상 변경
    cell.addEventListener('click', (e) => {
        if (isAdmin && e.shiftKey) {
            // 관리자 + Shift: 색상 변경
            openColorPicker(type, num, cell);
        } else {
            // 일반 클릭: 에피소드 페이지로 이동
            window.location.href = `episode-edit.html?type=${type}&num=${num}`;
        }
    });
    
    return cell;
}

// 색상 선택 프롬프트
async function openColorPicker(type, num, cellElement) {
    const colorNames = colors.map(c => c.name);
    colorNames.unshift('없음');
    
    const currentEpisode = episodes.find(ep => ep.type === type && ep.episode_num === num);
    const currentColor = currentEpisode?.color || '없음';
    
    const message = `${type === 'manga' ? '만화' : '애니'} ${num}화의 색상을 선택하세요:\n\n${colorNames.map((name, i) => `${i}. ${name}`).join('\n')}\n\n(일반 클릭으로 상세 페이지 이동 가능)`;
    const input = prompt(message, currentColor);
    
    if (input === null) return; // 취소
    
    // 번호 또는 이름으로 입력 가능
    let selectedColor = '';
    const inputNum = parseInt(input);
    if (!isNaN(inputNum) && inputNum >= 0 && inputNum < colorNames.length) {
        selectedColor = colorNames[inputNum] === '없음' ? '' : colorNames[inputNum];
    } else {
        selectedColor = input === '없음' ? '' : input;
    }
    
    // 저장
    const episodeData = {
        type,
        episode_num: num,
        color: selectedColor || null,
        notes: currentEpisode?.notes || null,
        main_characters: currentEpisode?.main_characters || [],
        supporting_characters: currentEpisode?.supporting_characters || []
    };
    
    const success = await saveEpisode(episodeData);
    if (success) {
        await loadEpisodes();
        // 셀 색상 업데이트
        if (selectedColor) {
            const color = colors.find(c => c.name === selectedColor);
            if (color) {
                cellElement.style.backgroundColor = color.hex;
                const rgb = hexToRgb(color.hex);
                const brightness = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
                cellElement.style.color = brightness > 128 ? '#000' : '#fff';
            }
        } else {
            cellElement.style.backgroundColor = 'white';
            cellElement.style.color = '#333';
        }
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
