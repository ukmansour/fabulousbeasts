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
let currentEpisodeData = null;
let isEditMode = false;

// 선택된 캐릭터 추적 (검색 중에도 유지)
let selectedMainCharacters = new Set();
let selectedSuppCharacters = new Set();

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
        
        // 편집 버튼 표시
        console.log('User is admin:', isAdmin);
        if (isAdmin) {
            document.getElementById('edit-mode-btn').style.display = 'block';
            console.log('Edit button shown');
        } else {
            console.log('Edit button hidden - not admin');
        }
    } else {
        if (userInfo) {
            userInfo.innerHTML = '<a href="auth.html" class="nav-link" style="color:white; text-decoration:none; font-size:12px;">로그인</a>';
        }
    }
});

// 초기화
(async () => {
    // 제목 설정 (클릭 가능하게)
    const typeText = episodeType === 'manga' ? '만화' : '애니';
    const titleEl = document.getElementById('episode-title');
    titleEl.innerHTML = `<a href="${episodeType === 'manga' ? 'manga.html?chapter=' + episodeNum : 'watch.html'}" style="color: #212529; text-decoration: none; cursor: pointer; transition: color 0.2s;" onmouseover="this.style.color='#495057'" onmouseout="this.style.color='#212529'">${typeText} ${episodeNum}화</a>`;
    document.title = `${typeText} ${episodeNum}화 - 유수언`;
    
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
    
    // 모드 전환 이벤트
    document.getElementById('edit-mode-btn').addEventListener('click', enterEditMode);
    document.getElementById('cancel-edit-btn').addEventListener('click', exitEditMode);
    
    // 저장 버튼 이벤트
    document.getElementById('edit-form').addEventListener('submit', saveEpisode);
    
    // 초기 뷰 모드 렌더링
    renderViewMode();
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
            console.log('Loaded colors:', colors);
        }
    } catch (e) {
        console.error('색상 로드 실패:', e);
    }
}

// 캐릭터 목록 로드
async function loadCharacters() {
    try {
        const res = await fetch('/api/images');
        console.log('Fetch /api/images response:', res.status);
        if (res.ok) {
            const allData = await res.json();
            console.log('Total documents loaded:', allData.length);
            console.log('Sample data:', allData.slice(0, 3));
            
            // 모든 문서를 캐릭터 목록으로 사용 (필터링 제거)
            characters = allData;
            
            // 한글 초성순으로 정렬
            characters.sort((a, b) => {
                const nameA = (a.name || a.title || '').trim();
                const nameB = (b.name || b.title || '').trim();
                return nameA.localeCompare(nameB, 'ko-KR');
            });
            
            console.log('Total characters available:', characters.length);
            console.log('Character names:', characters.slice(0, 10).map(c => c.name || c.title));
        } else {
            console.error('Failed to fetch images:', res.status, res.statusText);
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
            
            currentEpisodeData = episode || {
                type: episodeType,
                episode_num: episodeNum,
                color: null,
                notes: null,
                main_characters: [],
                supporting_characters: []
            };
        }
    } catch (e) {
        console.error('에피소드 데이터 로드 실패:', e);
        currentEpisodeData = {
            type: episodeType,
            episode_num: episodeNum,
            color: null,
            notes: null,
            main_characters: [],
            supporting_characters: []
        };
    }
}

// 읽기 모드 렌더링
function renderViewMode() {
    // 제목 표시 (커스텀 제목이 있으면 우선 사용) - 클릭 가능
    const typeText = episodeType === 'manga' ? '만화' : '애니';
    const titleEl = document.getElementById('episode-title');
    const viewUrl = episodeType === 'manga' ? `manga.html?chapter=${episodeNum}` : 'watch.html';
    
    if (currentEpisodeData.title) {
        titleEl.innerHTML = `<a href="${viewUrl}" style="color: #212529; text-decoration: none; cursor: pointer; transition: color 0.2s;" onmouseover="this.style.color='#495057'" onmouseout="this.style.color='#212529'">제${episodeNum}화: ${currentEpisodeData.title}</a>`;
        document.title = `제${episodeNum}화: ${currentEpisodeData.title} - 유수언`;
    } else {
        titleEl.innerHTML = `<a href="${viewUrl}" style="color: #212529; text-decoration: none; cursor: pointer; transition: color 0.2s;" onmouseover="this.style.color='#495057'" onmouseout="this.style.color='#212529'">${typeText} ${episodeNum}화</a>`;
        document.title = `${typeText} ${episodeNum}화 - 유수언`;
    }
    
    // 내용
    const contentView = document.getElementById('episode-content-view');
    if (currentEpisodeData.notes) {
        contentView.innerHTML = renderMarkdown(currentEpisodeData.notes);
    } else {
        contentView.innerHTML = '<p style="color: #999;">내용이 없습니다.</p>';
    }
    
    // 소속편목 (가로 전체, 색상 배경)
    const colorView = document.getElementById('episode-color-view');
    if (currentEpisodeData.color) {
        const color = colors.find(c => c.name === currentEpisodeData.color);
        if (color) {
            colorView.style.background = color.hex;
            colorView.style.color = getContrastColor(color.hex);
            colorView.innerHTML = `<span style="font-size: 0.9rem; opacity: 0.8;">소속편목</span><br><span style="font-size: 1.2rem;">${color.name}</span>`;
        } else {
            colorView.style.background = '#f8f9fa';
            colorView.style.color = '#333';
            colorView.innerHTML = `<span style="font-size: 0.9rem; opacity: 0.8;">소속편목</span><br><span style="font-size: 1.2rem;">${currentEpisodeData.color}</span>`;
        }
    } else {
        colorView.style.background = '#f8f9fa';
        colorView.style.color = '#999';
        colorView.innerHTML = `<span style="font-size: 0.9rem; opacity: 0.8;">소속편목</span><br><span style="font-size: 1.2rem;">없음</span>`;
    }
    
    // 주연 캐릭터 (카드 형식)
    const mainView = document.getElementById('main-characters-view');
    if (currentEpisodeData.main_characters && currentEpisodeData.main_characters.length > 0) {
        mainView.innerHTML = '';
        currentEpisodeData.main_characters.forEach(id => {
            const char = characters.find(c => c.title === id);
            if (char) {
                const card = createCharacterCard(char);
                mainView.appendChild(card);
            }
        });
    } else {
        mainView.innerHTML = '<p style="color: #999; width: 100%;">없음</p>';
    }
    
    // 조연 캐릭터 (카드 형식)
    const suppView = document.getElementById('supporting-characters-view');
    if (currentEpisodeData.supporting_characters && currentEpisodeData.supporting_characters.length > 0) {
        suppView.innerHTML = '';
        currentEpisodeData.supporting_characters.forEach(id => {
            const char = characters.find(c => c.title === id);
            if (char) {
                const card = createCharacterCard(char);
                suppView.appendChild(card);
            }
        });
    } else {
        suppView.innerHTML = '<p style="color: #999; width: 100%;">없음</p>';
    }
}

// 캐릭터 카드 생성
function createCharacterCard(char) {
    const card = document.createElement('a');
    card.href = `detail.html#${encodeURIComponent(char.title)}`;
    card.style.cssText = `
        display: flex;
        flex-direction: column;
        align-items: center;
        text-decoration: none;
        color: #333;
        padding: 0.75rem;
        border: 1px solid #ddd;
        border-radius: 4px;
        background: white;
        transition: all 0.2s;
        min-width: 100px;
    `;
    
    card.onmouseenter = function() {
        this.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)';
        this.style.transform = 'translateY(-2px)';
    };
    card.onmouseleave = function() {
        this.style.boxShadow = 'none';
        this.style.transform = 'translateY(0)';
    };
    
    // 프로필 이미지
    const img = document.createElement('img');
    img.src = char.image || 'https://via.placeholder.com/80?text=No+Image';
    img.alt = char.name || char.title;
    img.style.cssText = `
        width: 80px;
        height: 80px;
        border-radius: 50%;
        object-fit: cover;
        margin-bottom: 0.5rem;
        border: 2px solid #e9ecef;
    `;
    card.appendChild(img);
    
    // 이름
    const name = document.createElement('div');
    name.textContent = char.name || char.title;
    name.style.cssText = `
        font-size: 0.9rem;
        font-weight: 600;
        text-align: center;
        word-break: keep-all;
    `;
    card.appendChild(name);
    
    return card;
}

// 배경색에 따른 텍스트 색상 결정
function getContrastColor(hexColor) {
    // HEX를 RGB로 변환
    const r = parseInt(hexColor.substr(1, 2), 16);
    const g = parseInt(hexColor.substr(3, 2), 16);
    const b = parseInt(hexColor.substr(5, 2), 16);
    
    // 밝기 계산 (YIQ 공식)
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    
    return brightness > 128 ? '#333' : '#fff';
}

// Markdown 렌더링
function renderMarkdown(markdown) {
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
    html = html.replace(/!\[(.+?)\]\((.+?)\)/g, '<img src="$2" alt="$1" style="max-width: 100%; height: auto;">');
    
    // 목록
    html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');
    
    // 구분선
    html = html.replace(/^---$/gm, '<hr>');
    
    // 줄바꿈
    html = html.replace(/\n\n/g, '</p><p>');
    html = '<p>' + html + '</p>';
    
    return html;
}

// 편집 모드 진입
function enterEditMode() {
    if (!isAdmin) {
        alert('편집 권한이 없습니다.');
        return;
    }
    
    isEditMode = true;
    
    // 선택된 캐릭터 Set 초기화 (DB에서 로드된 데이터로)
    selectedMainCharacters = new Set(currentEpisodeData.main_characters || []);
    selectedSuppCharacters = new Set(currentEpisodeData.supporting_characters || []);
    
    // 모드 전환
    document.getElementById('view-mode').style.display = 'none';
    document.getElementById('edit-form').style.display = 'block';
    document.getElementById('edit-mode-btn').style.display = 'none';
    
    // 편집 폼에 데이터 채우기
    document.getElementById('episode-title-input').value = currentEpisodeData.title || '';
    document.getElementById('episode-content').value = currentEpisodeData.notes || '';
    
    if (currentEpisodeData.color) {
        document.getElementById('episode-color').value = currentEpisodeData.color;
    }
    
    // 캐릭터 선택 (체크박스) - 체크 상태는 renderCharacterOptions에서 처리
    
    // 검색 기능
    const searchMain = document.getElementById('search-main');
    const searchSupp = document.getElementById('search-supp');
    
    if (searchMain) {
        searchMain.oninput = (e) => {
            renderCharacterOptions(e.target.value, searchSupp.value);
        };
    }
    
    if (searchSupp) {
        searchSupp.oninput = (e) => {
            renderCharacterOptions(searchMain.value, e.target.value);
        };
    }
}

// 편집 모드 종료
function exitEditMode() {
    isEditMode = false;
    
    // 모드 전환
    document.getElementById('view-mode').style.display = 'block';
    document.getElementById('edit-form').style.display = 'none';
    if (isAdmin) {
        document.getElementById('edit-mode-btn').style.display = 'block';
    }
    
    // 뷰 모드 다시 렌더링
    renderViewMode();
}

// 색상 옵션 렌더링
function renderColorOptions() {
    const select = document.getElementById('episode-color');
    select.innerHTML = '<option value="">없음</option>';
    
    console.log('Rendering color options, colors count:', colors.length);
    
    colors.forEach(color => {
        const option = document.createElement('option');
        option.value = color.name;
        option.textContent = color.name;
        select.appendChild(option);
    });
}

// 캐릭터 옵션 렌더링
function renderCharacterOptions(filterMain = '', filterSupp = '') {
    const mainContainer = document.getElementById('main-characters');
    const suppContainer = document.getElementById('supporting-characters');
    
    console.log('Rendering character options, characters:', characters.length);
    
    // 현재 체크된 캐릭터들을 Set에 저장 (모든 체크박스 확인)
    document.querySelectorAll('.char-checkbox-main:checked').forEach(cb => {
        selectedMainCharacters.add(cb.value);
    });
    document.querySelectorAll('.char-checkbox-supp:checked').forEach(cb => {
        selectedSuppCharacters.add(cb.value);
    });
    
    mainContainer.innerHTML = '';
    suppContainer.innerHTML = '';
    
    if (characters.length === 0) {
        mainContainer.innerHTML = '<p style="color: #999; font-size: 0.85rem; padding: 1rem;">문서가 없습니다. 먼저 위키 문서를 작성해주세요.</p>';
        suppContainer.innerHTML = '<p style="color: #999; font-size: 0.85rem; padding: 1rem;">문서가 없습니다. 먼저 위키 문서를 작성해주세요.</p>';
        console.warn('No characters to render');
        return;
    }
    
    // 필터링된 캐릭터 목록
    const filteredForMain = characters.filter(char => {
        const name = (char.name || char.title || '').toLowerCase();
        return name.includes(filterMain.toLowerCase());
    });
    
    const filteredForSupp = characters.filter(char => {
        const name = (char.name || char.title || '').toLowerCase();
        return name.includes(filterSupp.toLowerCase());
    });
    
    // 주연 체크박스
    if (filteredForMain.length === 0) {
        mainContainer.innerHTML = '<p style="color: #999; font-size: 0.85rem; padding: 1rem;">검색 결과가 없습니다.</p>';
    } else {
        filteredForMain.forEach(char => {
            const mainLabel = document.createElement('label');
            mainLabel.style.display = 'block';
            mainLabel.style.padding = '0.3rem';
            mainLabel.style.cursor = 'pointer';
            mainLabel.onmouseenter = function() { this.style.background = '#f8f9fa'; };
            mainLabel.onmouseleave = function() { this.style.background = 'transparent'; };
            
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = 'char-checkbox-main';
            checkbox.value = char.title;
            checkbox.style.marginRight = '0.5rem';
            
            // Set에 있는지 확인하여 체크 상태 복원
            checkbox.checked = selectedMainCharacters.has(char.title);
            
            // 체크박스 변경 시 Set 업데이트
            checkbox.onchange = function() {
                if (this.checked) {
                    selectedMainCharacters.add(char.title);
                } else {
                    selectedMainCharacters.delete(char.title);
                }
            };
            
            const span = document.createElement('span');
            span.style.fontSize = '0.9rem';
            span.textContent = char.name || char.title;
            
            mainLabel.appendChild(checkbox);
            mainLabel.appendChild(span);
            mainContainer.appendChild(mainLabel);
        });
    }
    
    // 조연 체크박스
    if (filteredForSupp.length === 0) {
        suppContainer.innerHTML = '<p style="color: #999; font-size: 0.85rem; padding: 1rem;">검색 결과가 없습니다.</p>';
    } else {
        filteredForSupp.forEach(char => {
            const suppLabel = document.createElement('label');
            suppLabel.style.display = 'block';
            suppLabel.style.padding = '0.3rem';
            suppLabel.style.cursor = 'pointer';
            suppLabel.onmouseenter = function() { this.style.background = '#f8f9fa'; };
            suppLabel.onmouseleave = function() { this.style.background = 'transparent'; };
            
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = 'char-checkbox-supp';
            checkbox.value = char.title;
            checkbox.style.marginRight = '0.5rem';
            
            // Set에 있는지 확인하여 체크 상태 복원
            checkbox.checked = selectedSuppCharacters.has(char.title);
            
            // 체크박스 변경 시 Set 업데이트
            checkbox.onchange = function() {
                if (this.checked) {
                    selectedSuppCharacters.add(char.title);
                } else {
                    selectedSuppCharacters.delete(char.title);
                }
            };
            
            const span = document.createElement('span');
            span.style.fontSize = '0.9rem';
            span.textContent = char.name || char.title;
            
            suppLabel.appendChild(checkbox);
            suppLabel.appendChild(span);
            suppContainer.appendChild(suppLabel);
        });
    }
}

// 에피소드 저장
async function saveEpisode(e) {
    e.preventDefault();
    
    if (!isAdmin) {
        alert('편집 권한이 없습니다.');
        return;
    }
    
    const title = document.getElementById('episode-title-input').value.trim();
    const color = document.getElementById('episode-color').value;
    const content = document.getElementById('episode-content').value;
    
    // Set에서 선택된 캐릭터 수집 (Set을 배열로 변환)
    const mainChars = Array.from(selectedMainCharacters);
    const suppChars = Array.from(selectedSuppCharacters);
    
    const data = {
        type: episodeType,
        episode_num: episodeNum,
        title: title || null,
        color: color || null,
        notes: content || null,
        main_characters: mainChars,
        supporting_characters: suppChars
    };
    
    console.log('Saving episode data:', data);
    
    try {
        const res = await fetch('/api/timeline/episodes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        
        console.log('Save response status:', res.status);
        
        if (res.ok) {
            const result = await res.json();
            console.log('Save result:', result);
            alert('저장되었습니다!');
            currentEpisodeData = data;
            exitEditMode();
        } else {
            const errorText = await res.text();
            console.error('Save failed:', errorText);
            alert('저장 실패: ' + errorText);
        }
    } catch (e) {
        console.error('저장 실패:', e);
        alert('저장 중 오류가 발생했습니다: ' + e.message);
    }
}
