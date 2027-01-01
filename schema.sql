-- Cloudflare D1 SQL Schema for Wiki Pages
-- Run this using: npx wrangler d1 execute <DATABASE_NAME> --file=schema.sql

CREATE TABLE IF NOT EXISTS wiki_pages (
    title TEXT PRIMARY KEY,           -- 문서 제목 (Firestore의 doc ID)
    name TEXT,                       -- 표시 이름 (인포박스 상단)
    content TEXT NOT NULL,           -- 본문 내용 (Markdown)
    author TEXT,                     -- 작성자/수정자
    category TEXT,                   -- 카테고리
    species TEXT,                    -- 종족 (인포박스)
    nation TEXT,                     -- 국적 (인포박스)
    alias TEXT,                      -- 별명 (인포박스)
    birthday TEXT,                   -- 생일 (인포박스)
    image TEXT,                      -- 대표 이미지 URL
    gallery TEXT,                    -- 갤러리 이미지 URL 목록 (JSON string: ["url1", "url2"])
    custom_info TEXT,                -- 커스텀 정보 목록 (JSON string: [{"key": "무기", "value": "검"}])
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP -- 수정 시간
);

-- 인덱스 추가 (카테고리별 검색이나 최신순 정렬 최적화)
CREATE INDEX IF NOT EXISTS idx_wiki_pages_updated_at ON wiki_pages(updated_at);
CREATE INDEX IF NOT EXISTS idx_wiki_pages_category ON wiki_pages(category);

-- 사용자 권한 테이블
CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    role TEXT DEFAULT 'member',
    name TEXT,
    nickname TEXT, -- 하위 호환성 유지
    email TEXT,
    is_banned INTEGER DEFAULT 0, -- 0: false, 1: true
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 수정 이력(History) 테이블
CREATE TABLE IF NOT EXISTS wiki_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT,
    author TEXT,
    edited_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
-- 사이트 설정 (공지사항, 소식 등)
CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT
);

-- 기본값 삽입 (중복 방지)
INSERT OR IGNORE INTO site_settings (key, value) VALUES ('notice', '- 유수언 위키 리뉴얼 오픈!\n- 2026.04.30 베타 버전 출시');
INSERT OR IGNORE INTO site_settings (key, value) VALUES ('news', '- 신규 캐릭터 추가 준비 중\n- 시스템 최적화 완료');

-- ===== 타임라인 시스템 테이블 =====

-- 색상 팔레트 테이블
CREATE TABLE IF NOT EXISTS timeline_colors (
    name TEXT PRIMARY KEY,           -- 색상 이름 (예: "핑크", "파랑")
    hex TEXT NOT NULL,               -- 색상 코드 (예: "#ff69b4")
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 에피소드 정보 테이블
CREATE TABLE IF NOT EXISTS timeline_episodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,              -- 'manga' 또는 'anime'
    episode_num INTEGER NOT NULL,    -- 화 번호
    color TEXT,                      -- 색상 이름 (timeline_colors.name 참조)
    notes TEXT,                      -- 메모/설명
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(type, episode_num)        -- type과 episode_num 조합은 고유
);

-- 에피소드-캐릭터 관계 테이블
CREATE TABLE IF NOT EXISTS episode_characters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    episode_id INTEGER NOT NULL,     -- timeline_episodes.id 참조
    character_id TEXT NOT NULL,      -- wiki_pages.title 참조 (캐릭터 문서 제목)
    role TEXT NOT NULL,              -- 'main' (주연) 또는 'supporting' (조연)
    FOREIGN KEY (episode_id) REFERENCES timeline_episodes(id) ON DELETE CASCADE,
    UNIQUE(episode_id, character_id, role)
);

-- 타임라인 콘텐츠 테이블 (세계관 설명 텍스트)
CREATE TABLE IF NOT EXISTS timeline_content (
    id INTEGER PRIMARY KEY CHECK (id = 1), -- 단일 레코드만 허용
    content TEXT,                    -- 세계관 설명 텍스트
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 기본 레코드 삽입
INSERT OR IGNORE INTO timeline_content (id, content) VALUES (1, '');

-- 인덱스 추가
CREATE INDEX IF NOT EXISTS idx_timeline_episodes_type ON timeline_episodes(type);
CREATE INDEX IF NOT EXISTS idx_episode_characters_character ON episode_characters(character_id);
CREATE INDEX IF NOT EXISTS idx_episode_characters_role ON episode_characters(role);

-- 타임라인 색상 팔레트
CREATE TABLE IF NOT EXISTS timeline_colors (
    name TEXT PRIMARY KEY,
    hex TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 타임라인 에피소드 정보
CREATE TABLE IF NOT EXISTS timeline_episodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,           -- 'manga' or 'anime'
    episode_num INTEGER NOT NULL,
    color TEXT,                   -- 색상 이름 (timeline_colors.name 참조)
    notes TEXT,                   -- 에피소드 설명 (Markdown)
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(type, episode_num)
);

-- 에피소드-캐릭터 관계 (주연/조연)
CREATE TABLE IF NOT EXISTS episode_characters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    episode_id INTEGER NOT NULL,
    character_id TEXT NOT NULL,   -- wiki_pages.title
    role TEXT NOT NULL,           -- 'main' or 'supporting'
    FOREIGN KEY (episode_id) REFERENCES timeline_episodes(id) ON DELETE CASCADE
);

-- 타임라인 문서 콘텐츠
CREATE TABLE IF NOT EXISTS timeline_content (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    content TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 기본 콘텐츠 삽입
INSERT OR IGNORE INTO timeline_content (id, content) VALUES (1, '');

-- 인덱스
CREATE INDEX IF NOT EXISTS idx_timeline_episodes_type_num ON timeline_episodes(type, episode_num);
CREATE INDEX IF NOT EXISTS idx_episode_characters_episode ON episode_characters(episode_id);
CREATE INDEX IF NOT EXISTS idx_episode_characters_character ON episode_characters(character_id);
