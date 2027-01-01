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
let mainCharacters = [];
let supportingCharacters = [];

// 권한 확인
onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    isAdmin = false;
    
    const userInfo = document.getElementById('user-info');
    const adminNotice = document.getElementById('admin-notice');
    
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
    
    // 편집 권한 설정
    if (isAdmin) {
        document.getElementById('episode-color').disabled = false;
        document.getElementById('episode-notes').disabled = false;
        document.getElementById('save-btn').disabled = false;
        if (adminNotice) adminNotice.style.display = 'none';
    } else {
        if (adminNotice) adminNotice.style.display = 'block';
    }
});

// 초기화
(async () => {
    // 제목 설정
    const typeText = episodeType === 'manga' ? '만화' : '애니';
    document.getElementById('episode-title').textContent = `${typeText} ${episodeNum}화`;
    document.title = `${typeText} ${episodeNum}화 편집 - 유수언`;
    
    // 데이터 로드
    await loadColors();
    await loadCharacters();
    await loadEpisodeData();
    
    // 색상 옵션 렌더링
    renderColorOptions();
    
    // 캐릭터 그리드 렌더링
    renderCharacterGrids();
    
    // 저장 버튼 이벤트
    document.getElementById('save-btn').addEventListener('click', saveEpisode);
})();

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
        const res = await fetch('/api/images');
        if (res.ok) {
            const allData = await res.json();
            characters = allData.filter(item => item.category === '캐릭터');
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
                
                // 노트
                if (episode.notes) {
                    document.getElementById('episode-notes').value = episode.notes;
                }
                
                // 캐릭터
                mainCharacters = episode.main_characters || [];
                supportingCharacters = episode.supporting_characters || [];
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

// 캐릭터 그리드 렌더링
function renderCharacterGrids() {
    const mainGrid = document.getElementById('main-characters-grid');
    const supportingGrid = document.getElementById('supporting-characters-grid');
    
    mainGrid.innerHTML = '';
    supportingGrid.innerHTML = '';
    
    characters.forEach(char => {
        // 주연 그리드
        const mainCard = createCharacterCard(char, 'main');
        mainGrid.appendChild(mainCard);
        
        // 조연 그리드
        const supportingCard = createCharacterCard(char, 'supporting');
        supportingGrid.appendChild(supportingCard);
    });
}

// 캐릭터 카드 생성
function createCharacterCard(character, role) {
    const card = document.createElement('div');
    card.className = 'character-card';
    card.dataset.charId = character.title;
    card.dataset.role = role;
    
    // 선택 상태 확인
    const isSelected = role === 'main' 
        ? mainCharacters.includes(character.title)
        : supportingCharacters.includes(character.title);
    
    if (isSelected) {
        card.classList.add('selected');
    }
    
    // 이미지
    const img = document.createElement('img');
    img.src = character.image || '/placeholder.png';
    img.alt = character.name || character.title;
    img.onerror = () => img.src = '/placeholder.png';
    
    // 이름
    const name = document.createElement('div');
    name.className = 'character-name';
    name.textContent = character.name || character.title;
    
    card.appendChild(img);
    card.appendChild(name);
    
    // 클릭 이벤트
    card.addEventListener('click', () => {
        if (!isAdmin) {
            alert('캐릭터 선택은 관리자만 가능합니다.');
            return;
        }
        
        toggleCharacter(character.title, role, card);
    });
    
    return card;
}

// 캐릭터 선택/해제
function toggleCharacter(charId, role, cardElement) {
    if (role === 'main') {
        const index = mainCharacters.indexOf(charId);
        if (index >= 0) {
            mainCharacters.splice(index, 1);
            cardElement.classList.remove('selected');
        } else {
            mainCharacters.push(charId);
            cardElement.classList.add('selected');
        }
    } else {
        const index = supportingCharacters.indexOf(charId);
        if (index >= 0) {
            supportingCharacters.splice(index, 1);
            cardElement.classList.remove('selected');
        } else {
            supportingCharacters.push(charId);
            cardElement.classList.add('selected');
        }
    }
}

// 에피소드 저장
async function saveEpisode() {
    if (!isAdmin) {
        alert('편집 권한이 없습니다.');
        return;
    }
    
    const color = document.getElementById('episode-color').value;
    const notes = document.getElementById('episode-notes').value;
    
    const data = {
        type: episodeType,
        episode_num: episodeNum,
        color: color || null,
        notes: notes || null,
        main_characters: mainCharacters,
        supporting_characters: supportingCharacters
    };
    
    try {
        const res = await fetch('/api/timeline/episodes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        
        if (res.ok) {
            alert('저장되었습니다!');
            // 타임라인으로 돌아가기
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
