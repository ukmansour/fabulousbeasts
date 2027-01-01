import { auth } from './firebase-config.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// URL 파라미터에서 타입과 에피소드 번호 가져오기
const params = new URLSearchParams(window.location.search);
const episodeType = params.get('type'); // 'manga' or 'anime'
const episodeNum = parseInt(params.get('num'));

let currentUser = null;
let isAdmin = false;
let colors = [];
let characters = [];

// 권한 확인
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
                ${isAdmin ? '<a href="admin.html" class="nav-link" style="border:1px solid white; padding:2px 5px; border-radius:3px; margin-right:10px;">관리자</a>' : ''}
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
            userInfo.innerHTML = '<a href="auth.html" class="nav-link" style="color:white; text-decoration:none; font-size:12px;">로그인</a>';
        }
    }
    
    // 편집 권한 없으면 경고
    if (!isAdmin && !currentUser) {
        alert('에피소드 편집은 관리자만 가능합니다. 로그인 후 이용해주세요.');
    } else if (!isAdmin) {
        alert('에피소드 편집은 관리자만 가능합니다.');
    }
});

// 초기화
(async () => {
    // 제목 설정
    const typeText = episodeType === 'manga' ? '만화' : '애니';
    document.getElementById('episode-title').textContent = `${typeText} ${episodeNum}화 편집`;
    document.title = `${typeText} ${episodeNum}화 편집 - 유수언`;
    
    // 데이터 로드
    await loadColors();
    await loadCharacters();
    await loadEpisodeData();
    
    // 색상 옵션 렌더링
    renderColorOptions();
    
    // 캐릭터 옵션 렌더링
    renderCharacterOptions();
    
    // Toolbar 이벤트
    initToolbar();
    
    // 저장 버튼 이벤트
    document.getElementById('edit-form').addEventListener('submit', saveEpisode);
})();

// Toolbar 초기화
function initToolbar() {
    document.querySelectorAll('.toolbar-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const textarea = document.getElementById('episode-content');
            const insert = btn.dataset.insert;
            const wrap = btn.dataset.wrap;
            
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const text = textarea.value;
            const selectedText = text.substring(start, end);
            
            if (wrap) {
                // 텍스트 감싸기
                const newText = text.substring(0, start) + wrap + selectedText + wrap + text.substring(end);
                textarea.value = newText;
                textarea.selectionStart = start + wrap.length;
                textarea.selectionEnd = end + wrap.length;
            } else if (insert) {
                // 텍스트 삽입
                const newText = text.substring(0, start) + insert + text.substring(end);
                textarea.value = newText;
                textarea.selectionStart = textarea.selectionEnd = start + insert.length;
            }
            
            textarea.focus();
        });
    });
}

// 색상 목록 로드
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

// 캐릭터 목록 로드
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

// 에피소드 데이터 로드
async function loadEpisodeData() {
    try {
        const res = await fetch('/api/timeline/episodes');
        if (res.ok) {
            const episodes = await res.json();
            const episode = episodes.find(ep => ep.type === episodeType && ep.episode_num === episodeNum);
            
            if (episode) {
                // 색상
                if (episode.color) {
                    document.getElementById('episode-color').value = episode.color;
                }
                
                // 노트 (본문 내용)
                if (episode.notes) {
                    document.getElementById('episode-content').value = episode.notes;
                }
                
                // 캐릭터
                if (episode.main_characters) {
                    const mainSelect = document.getElementById('main-characters');
                    Array.from(mainSelect.options).forEach(opt => {
                        if (episode.main_characters.includes(opt.value)) {
                            opt.selected = true;
                        }
                    });
                }
                
                if (episode.supporting_characters) {
                    const suppSelect = document.getElementById('supporting-characters');
                    Array.from(suppSelect.options).forEach(opt => {
                        if (episode.supporting_characters.includes(opt.value)) {
                            opt.selected = true;
                        }
                    });
                }
            }
        }
    } catch (e) {
        console.error('에피소드 데이터 로드 실패:', e);
    }
}

// 색상 옵션 렌더링
function renderColorOptions() {
    const select = document.getElementById('episode-color');
    select.innerHTML = '<option value="">없음</option>';
    
    colors.forEach(color => {
        const option = document.createElement('option');
        option.value = color.name;
        option.textContent = color.name;
        select.appendChild(option);
    });
}

// 캐릭터 옵션 렌더링
function renderCharacterOptions() {
    const mainSelect = document.getElementById('main-characters');
    const suppSelect = document.getElementById('supporting-characters');
    
    characters.forEach(char => {
        const mainOpt = document.createElement('option');
        mainOpt.value = char.id;
        mainOpt.textContent = char.name_ko || char.id;
        mainSelect.appendChild(mainOpt);
        
        const suppOpt = document.createElement('option');
        suppOpt.value = char.id;
        suppOpt.textContent = char.name_ko || char.id;
        suppSelect.appendChild(suppOpt);
    });
}

// 에피소드 저장
async function saveEpisode(e) {
    e.preventDefault();
    
    if (!isAdmin) {
        alert('편집 권한이 없습니다.');
        return;
    }
    
    const color = document.getElementById('episode-color').value;
    const content = document.getElementById('episode-content').value;
    
    const mainSelect = document.getElementById('main-characters');
    const mainChars = Array.from(mainSelect.selectedOptions).map(opt => opt.value);
    
    const suppSelect = document.getElementById('supporting-characters');
    const suppChars = Array.from(suppSelect.selectedOptions).map(opt => opt.value);
    
    const data = {
        type: episodeType,
        episode_num: episodeNum,
        color: color || null,
        notes: content || null,
        main_characters: mainChars,
        supporting_characters: suppChars
    };
    
    try {
        const res = await fetch('/api/timeline/episodes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        
        if (res.ok) {
            alert('저장되었습니다!');
            setTimeout(() => {
                window.location.href = 'timeline.html';
            }, 500);
        } else {
            alert('저장 실패');
        }
    } catch (e) {
        console.error('저장 실패:', e);
        alert('저장 중 오류가 발생했습니다.');
    }
}
