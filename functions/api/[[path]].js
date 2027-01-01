/**
 * Cloudflare Pages Function: Wiki Backend (D1 + R2)
 * Handles all requests under /api/*
 * (Triggering fresh deploy to apply DB bindings)
 */

export async function onRequest(context) {
    const { request, env, params } = context;
    const url = new URL(request.url);
    const path = url.pathname;
    
    // API 경로 보정: /api/wiki -> /wiki (기존 worker.js 로직 재사용을 위해)
    const apiPath = path.replace(/^\/api/, '');

    console.log(`[Pages Function] Request: ${request.method} ${path} (apiPath: ${apiPath})`);

    // CORS Headers
    const corsHeaders = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Content-Type": "application/json"
    };

    // OPTIONS: CORS Preflight
    if (request.method === "OPTIONS") {
        return new Response(null, { headers: corsHeaders });
    }

    // === 자막 다운로드 프록시 ===
    if (request.method === "GET" && apiPath.startsWith("/subtitle/")) {
        try {
            const subtitlePath = decodeURIComponent(apiPath.replace("/subtitle/", ""));
            const githubUrl = `https://raw.githubusercontent.com/ukmansour/fabulousbeasts/main/${subtitlePath}`;
            
            console.log('[Subtitle Download]', subtitlePath);
            
            const response = await fetch(githubUrl);
            if (!response.ok) {
                return new Response("Subtitle not found", { status: 404 });
            }
            
            const content = await response.text();
            const fileName = subtitlePath.split('/').pop();
            
            return new Response(content, {
                headers: {
                    "Content-Type": "text/plain; charset=utf-8",
                    "Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"`,
                    "Access-Control-Allow-Origin": "*"
                }
            });
        } catch (err) {
            console.error('Subtitle download error:', err);
            return new Response("Error downloading subtitle: " + err.message, { status: 500 });
        }
    }

    // === R2 이미지 업로드 ===
    if (request.method === "POST" && apiPath === "/upload") {
        try {
            if (!env.BUCKET) return new Response(JSON.stringify({ error: "R2 BUCKET not bound" }), { status: 500, headers: corsHeaders });

            const formData = await request.formData();
            const file = formData.get("file");
            const folder = formData.get("folder") || "characters";

            if (!file) return new Response(JSON.stringify({ error: "No file" }), { status: 400, headers: corsHeaders });

            const ext = file.name.split(".").pop().toLowerCase() || "jpg";
            const safeName = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;

            await env.BUCKET.put(safeName, file.stream(), {
                httpMetadata: { contentType: file.type || "image/jpeg" }
            });

            // Worker를 통해 이미지 서빙 (Custom Domain 대신)
            const publicUrl = `https://wiki.fabulousbeasts.kr/api/r2/${encodeURIComponent(safeName)}`;
            
            console.log('R2 Upload successful:', safeName);
            
            return new Response(JSON.stringify({ success: true, url: publicUrl }), { headers: corsHeaders });
        } catch (err) {
            console.error('R2 Upload error:', err);
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // === R2 이미지 조회 (신규 형식: /api/r2/...) ===
    if (request.method === "GET" && apiPath.startsWith("/r2/")) {
        try {
            if (!env.BUCKET) return new Response("R2 BUCKET not bound", { status: 500 });

            const filename = decodeURIComponent(apiPath.replace("/r2/", ""));
            console.log('R2 GET request:', filename);
            const object = await env.BUCKET.get(filename);

            if (!object) {
                console.error('R2 object not found:', filename);
                return new Response("Image not found", { status: 404 });
            }

            const headers = new Headers();
            object.writeHttpMetadata(headers);
            headers.set("Cache-Control", "public, max-age=31536000"); // 1년 캐시
            headers.set("Access-Control-Allow-Origin", "*");

            return new Response(object.body, { headers });
        } catch (err) {
            console.error('R2 Get error:', err);
            return new Response("Error loading image: " + err.message, { status: 500 });
        }
    }

    // === 레거시 이미지 URL 리다이렉트 (media.fabulousbeasts.kr 대체) ===
    // 기존에 media.fabulousbeasts.kr로 저장된 이미지 URL을 처리
    if (request.method === "GET" && url.hostname === "media.fabulousbeasts.kr") {
        try {
            if (!env.BUCKET) return new Response("R2 BUCKET not bound", { status: 500 });

            const filename = url.pathname.substring(1); // Remove leading /
            console.log('Legacy media URL redirect:', filename);
            const object = await env.BUCKET.get(filename);

            if (!object) {
                console.error('Legacy R2 object not found:', filename);
                return new Response("Image not found", { status: 404 });
            }

            const headers = new Headers();
            object.writeHttpMetadata(headers);
            headers.set("Cache-Control", "public, max-age=31536000");
            headers.set("Access-Control-Allow-Origin", "*");

            return new Response(object.body, { headers });
        } catch (err) {
            console.error('Legacy R2 Get error:', err);
            return new Response("Error loading image: " + err.message, { status: 500 });
        }
    }

    // 1-1. GET: 특정 문서의 리비전 목록
    if (request.method === "GET" && apiPath.startsWith("/wiki/") && apiPath.endsWith("/revisions")) {
        const title = decodeURIComponent(apiPath.replace("/wiki/", "").replace("/revisions", ""));
        try {
            // [수정] 최대 4개까지만 조회하도록 LIMIT 추가
            const { results } = await env.DB.prepare("SELECT id, author, strftime('%Y-%m-%dT%H:%M:%SZ', edited_at) as edited_at FROM wiki_revisions WHERE title = ? ORDER BY edited_at DESC LIMIT 4").bind(title).all();
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 1-2. GET: 특정 리비전 내용 조회
    if (request.method === "GET" && apiPath.startsWith("/revision/")) {
        const id = apiPath.split("/").pop();
        try {
            const result = await env.DB.prepare("SELECT * FROM wiki_revisions WHERE id = ?").bind(id).first();
            if (!result) return new Response(JSON.stringify({ error: "Not Found" }), { status: 404, headers: corsHeaders });
            return new Response(JSON.stringify(result), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 1. GET: 특정 문서 조회
    if (request.method === "GET" && apiPath.startsWith("/wiki/")) {
        const title = decodeURIComponent(apiPath.split("/").pop());
        try {
            const result = await env.DB.prepare("SELECT * FROM wiki_pages WHERE title = ?").bind(title).first();
            if (!result) return new Response(JSON.stringify({ error: "Not Found" }), { status: 404, headers: corsHeaders });
            
            // [수정] 레거시 media URL 변환
            if (result.image && result.image.includes('media.fabulousbeasts.kr')) {
                const filename = result.image.replace(/https?:\/\/media\.fabulousbeasts\.kr\//, '');
                result.image = `https://wiki.fabulousbeasts.kr/api/r2/${encodeURIComponent(filename)}`;
            }
            
            // [수정] 갤러리 이미지들도 변환
            if (result.gallery) {
                try {
                    const gallery = typeof result.gallery === 'string' ? JSON.parse(result.gallery) : result.gallery;
                    if (Array.isArray(gallery)) {
                        result.gallery = JSON.stringify(gallery.map(url => {
                            if (url && url.includes('media.fabulousbeasts.kr')) {
                                const filename = url.replace(/https?:\/\/media\.fabulousbeasts\.kr\//, '');
                                return `https://wiki.fabulousbeasts.kr/api/r2/${encodeURIComponent(filename)}`;
                            }
                            return url;
                        }));
                    }
                } catch (e) {
                    console.error('Gallery parsing error:', e);
                }
            }
            
            return new Response(JSON.stringify(result), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 2. GET: 최근 변경 목록
    if (request.method === "GET" && apiPath === "/recent") {
        try {
            // [수정] 날짜 형식을 ISO와 유사하게 변환하여 브라우저 호환성 확보
            const { results } = await env.DB.prepare("SELECT title, author, category, strftime('%Y-%m-%dT%H:%M:%SZ', updated_at) as updated_at FROM wiki_pages ORDER BY updated_at DESC LIMIT 8").all();
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 2-2. GET: 사이트 설정 (공지/소식)
    if (request.method === "GET" && apiPath === "/settings") {
        try {
            // [추가] 테이블이 없을 경우를 대비해 생성 시도
            await env.DB.prepare("CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY, value TEXT)").run();
            
            const { results } = await env.DB.prepare("SELECT * FROM site_settings").all();
            const settings = {};
            results.forEach(r => settings[r.key] = r.value);
            return new Response(JSON.stringify(settings), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 2-1. GET: 모든 문서의 이미지/이름 목록 (홈페이지 동기화용)
    if (request.method === "GET" && apiPath === "/images") {
        try {
            const { results } = await env.DB.prepare("SELECT title, name, image, category, birthday FROM wiki_pages").all();
            
            // [수정] 레거시 media.fabulousbeasts.kr URL을 새로운 Worker 경로로 자동 변환
            const convertedResults = results.map(item => {
                if (item.image && item.image.includes('media.fabulousbeasts.kr')) {
                    // media.fabulousbeasts.kr/filename.jpg -> /api/r2/filename.jpg
                    const filename = item.image.replace(/https?:\/\/media\.fabulousbeasts\.kr\//, '');
                    item.image = `https://wiki.fabulousbeasts.kr/api/r2/${encodeURIComponent(filename)}`;
                }
                return item;
            });
            
            return new Response(JSON.stringify(convertedResults), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 3. POST: 문서 저장
    if (request.method === "POST" && apiPath === "/wiki") {
        try {
            const data = await request.json();
            const { title, oldTitle, name, content, author, category, species, nation, alias, birthday, infobox_color, image, gallery, custom_info } = data;

            // [추가] infobox_color 컬럼이 없으면 추가
            try {
                await env.DB.prepare(`ALTER TABLE wiki_pages ADD COLUMN infobox_color TEXT`).run();
            } catch (e) {
                // 이미 존재하면 무시
            }

            // [추가] 제목(ID) 변경 로직: oldTitle이 있고 title과 다를 경우 D1의 PK를 업데이트합니다.
            if (oldTitle && oldTitle !== title) {
                // 1. 새로운 제목이 이미 존재하는지 확인 (덮어쓰기 방지)
                const existing = await env.DB.prepare("SELECT title FROM wiki_pages WHERE title = ?").bind(title).first();
                if (existing) {
                    return new Response(JSON.stringify({ error: "이미 존재하는 제목입니다. 다른 이름을 사용해 주세요." }), { status: 400, headers: corsHeaders });
                }
                
                // 2. PK 업데이트
                await env.DB.prepare("UPDATE wiki_pages SET title = ? WHERE title = ?").bind(title, oldTitle).run();
                
                // 3. 관련 리비전 제목도 함께 업데이트
                try {
                    await env.DB.prepare("UPDATE wiki_revisions SET title = ? WHERE title = ?").bind(title, oldTitle).run();
                } catch (e) {
                    console.error("Revision title update failed:", e);
                }
            }

            await env.DB.prepare(`
                INSERT INTO wiki_pages (title, name, content, author, category, species, nation, alias, birthday, infobox_color, image, gallery, custom_info, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(title) DO UPDATE SET
                  name = excluded.name,
                  content = excluded.content,
                  author = excluded.author,
                  category = excluded.category,
                  species = excluded.species,
                  nation = excluded.nation,
                  alias = excluded.alias,
                  birthday = excluded.birthday,
                  infobox_color = excluded.infobox_color,
                  image = excluded.image,
                  gallery = excluded.gallery,
                  custom_info = excluded.custom_info,
                  updated_at = CURRENT_TIMESTAMP
            `).bind(
                title, name || "", content, author || "Anonymous", category || "기타",
                species || "", nation || "", alias || "", birthday || "", infobox_color || "#FFFFFF", image || "",
                gallery ? (typeof gallery === 'string' ? gallery : JSON.stringify(gallery)) : "[]",
                custom_info ? (typeof custom_info === 'string' ? custom_info : JSON.stringify(custom_info)) : "[]"
            ).run();

            // Revision 저장 (선택 사항)
            try {
                await env.DB.prepare("INSERT INTO wiki_revisions (title, content, author) VALUES (?, ?, ?)").bind(title, content, author || "Anonymous").run();
            } catch (e) {}

            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 4. User Role 관련
    if (request.method === "GET" && apiPath === "/users") {
        try {
            // avatar 컬럼 추가 (없는 경우에만)
            try {
                await env.DB.prepare(`ALTER TABLE users ADD COLUMN avatar TEXT`).run();
            } catch (e) {
                // 이미 존재하면 무시
            }
            
            const { results } = await env.DB.prepare("SELECT * FROM users ORDER BY updated_at DESC").all();
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    if (request.method === "GET" && apiPath.startsWith("/user/")) {
        const uid = apiPath.split("/").pop();
        
        // 디버깅: 모든 필드 반환
        const result = await env.DB.prepare("SELECT * FROM users WHERE uid = ?").bind(uid).first();
        console.log('[GET /user/]', uid, '결과:', result);
        
        return new Response(JSON.stringify(result || { role: "member" }), { headers: corsHeaders });
    }

    // Firebase → D1 전체 필드 복구용 (name, nickname, email, avatar 포함 덮어쓰기)
    if (request.method === "POST" && apiPath === "/user/sync") {
        try {
            const { uid, role, name, nickname, email, isBanned, avatar, secret } = await request.json();
            if (secret !== "9889") return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
            if (!uid) return new Response(JSON.stringify({ error: "Missing uid" }), { status: 400, headers: corsHeaders });

            await env.DB.prepare(`
                INSERT INTO users (uid, role, name, nickname, email, is_banned, avatar, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(uid) DO UPDATE SET
                    role = excluded.role,
                    name = excluded.name,
                    nickname = excluded.nickname,
                    email = excluded.email,
                    is_banned = excluded.is_banned,
                    avatar = CASE WHEN excluded.avatar IS NOT NULL THEN excluded.avatar ELSE avatar END,
                    updated_at = CURRENT_TIMESTAMP
            `).bind(uid, role || "member", name || nickname || "", nickname || name || "", email || "", isBanned ? 1 : 0, avatar || null).run();

            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    if (request.method === "POST" && apiPath === "/user/role") {
        try {
            const { uid, role, name, nickname, email, isBanned, avatar, secret } = await request.json();
            
            // 보안 코드(9889)가 있는 경우에만 권한(role), 차단 여부, 아바타를 수정할 수 있습니다.
            if (secret === "9889") {
                // role, is_banned, avatar만 업데이트 - name/nickname/email은 건드리지 않음
                // avatar가 명시적으로 전달된 경우에만 업데이트
                if (avatar !== undefined && avatar !== null) {
                    await env.DB.prepare(`
                        INSERT INTO users (uid, role, name, nickname, email, is_banned, avatar, updated_at)
                        VALUES (?, ?, '', '', '', ?, ?, CURRENT_TIMESTAMP)
                        ON CONFLICT(uid) DO UPDATE SET 
                            role = excluded.role,
                            is_banned = excluded.is_banned,
                            avatar = excluded.avatar,
                            updated_at = CURRENT_TIMESTAMP
                    `).bind(uid, role || "member", isBanned ? 1 : 0, avatar).run();
                } else {
                    await env.DB.prepare(`
                        INSERT INTO users (uid, role, name, nickname, email, is_banned, updated_at)
                        VALUES (?, ?, '', '', '', ?, CURRENT_TIMESTAMP)
                        ON CONFLICT(uid) DO UPDATE SET 
                            role = excluded.role,
                            is_banned = excluded.is_banned,
                            updated_at = CURRENT_TIMESTAMP
                    `).bind(uid, role || "member", isBanned ? 1 : 0).run();
                }
            } else {
                // 보안 코드가 없는 경우 (단순 가입/동기화), 기존 권한을 유지하며 정보만 업데이트합니다.
                await env.DB.prepare(`
                    INSERT INTO users (uid, role, name, nickname, email, is_banned, updated_at)
                    VALUES (?, 'member', ?, ?, ?, 0, CURRENT_TIMESTAMP)
                    ON CONFLICT(uid) DO UPDATE SET 
                        name = excluded.name,
                        nickname = excluded.nickname, 
                        email = excluded.email, 
                        updated_at = CURRENT_TIMESTAMP
                `).bind(uid, name || nickname || "", nickname || "", email || "").run();
            }
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 6. POST: 사이트 설정 저장
    if (request.method === "POST" && apiPath === "/settings") {
        try {
            const { notice, news, secret } = await request.json();
            if (secret !== "9889") return new Response("Unauthorized", { status: 401 });

            // [추가] 테이블 생성 보장
            await env.DB.prepare("CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY, value TEXT)").run();

            if (notice !== undefined) {
                await env.DB.prepare("INSERT OR REPLACE INTO site_settings (key, value) VALUES ('notice', ?)").bind(notice).run();
            }
            if (news !== undefined) {
                await env.DB.prepare("INSERT OR REPLACE INTO site_settings (key, value) VALUES ('news', ?)").bind(news).run();
            }

            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 7. GET: 댓글 목록 조회
    if (request.method === "GET" && apiPath === "/comments") {
        const episode = url.searchParams.get("episode");
        if (!episode) return new Response(JSON.stringify({ error: "Missing episode parameter" }), { status: 400, headers: corsHeaders });
        try {
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS video_comments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    episode_num INTEGER NOT NULL,
                    uid TEXT NOT NULL,
                    author TEXT NOT NULL,
                    content TEXT NOT NULL,
                    parent_id INTEGER,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `).run();
            
            // parent_id 컬럼 추가 (없는 경우에만)
            try {
                await env.DB.prepare(`ALTER TABLE video_comments ADD COLUMN parent_id INTEGER`).run();
            } catch (e) {
                // 이미 존재하면 무시
            }

            // 댓글과 사용자 아바타를 JOIN하여 조회
            const { results } = await env.DB.prepare(`
                SELECT 
                    c.id, 
                    c.episode_num, 
                    c.uid, 
                    c.author, 
                    c.content,
                    c.parent_id,
                    strftime('%Y-%m-%dT%H:%M:%SZ', c.created_at) as created_at,
                    u.avatar
                FROM video_comments c
                LEFT JOIN users u ON c.uid = u.uid
                WHERE c.episode_num = ? 
                ORDER BY COALESCE(c.parent_id, c.id), c.created_at ASC
            `).bind(episode).all();
            
            console.log('[댓글 조회]', episode, '댓글 수:', results.length);
            
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 8. POST: 댓글 작성
    if (request.method === "POST" && apiPath === "/comments") {
        try {
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS video_comments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    episode_num INTEGER NOT NULL,
                    uid TEXT NOT NULL,
                    author TEXT NOT NULL,
                    content TEXT NOT NULL,
                    parent_id INTEGER,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `).run();
            
            // parent_id 컬럼 추가 (없는 경우에만)
            try {
                await env.DB.prepare(`ALTER TABLE video_comments ADD COLUMN parent_id INTEGER`).run();
            } catch (e) {
                // 이미 존재하면 무시
            }

            const data = await request.json();
            const { episode_num, content, author, uid, parent_id } = data;
            if (!episode_num || !content || !author || !uid) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            await env.DB.prepare("INSERT INTO video_comments (episode_num, uid, author, content, parent_id) VALUES (?, ?, ?, ?, ?)").bind(episode_num, uid, author, content, parent_id || null).run();
            
            // 대댓글인 경우 원댓글 작성자에게 알림 생성
            if (parent_id) {
                try {
                    const parentComment = await env.DB.prepare("SELECT uid, author FROM video_comments WHERE id = ?").bind(parent_id).first();
                    if (parentComment && parentComment.uid !== uid) { // 자기 자신에게는 알림 안 보냄
                        await env.DB.prepare(`
                            CREATE TABLE IF NOT EXISTS notifications (
                                id INTEGER PRIMARY KEY AUTOINCREMENT,
                                recipient_uid TEXT NOT NULL,
                                sender_uid TEXT NOT NULL,
                                sender_name TEXT NOT NULL,
                                type TEXT NOT NULL,
                                content TEXT NOT NULL,
                                link TEXT,
                                is_read INTEGER DEFAULT 0,
                                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                            )
                        `).run();
                        
                        await env.DB.prepare(`
                            INSERT INTO notifications (recipient_uid, sender_uid, sender_name, type, content, link)
                            VALUES (?, ?, ?, 'reply', ?, ?)
                        `).bind(
                            parentComment.uid,
                            uid,
                            author,
                            `${author}님이 회차 ${episode_num}화 댓글에 답글을 남겼습니다`,
                            `/watch.html?episode=${episode_num}`
                        ).run();
                    }
                } catch (e) {
                    console.error('알림 생성 실패:', e);
                    // 알림 생성 실패해도 댓글은 등록됨
                }
            }
            
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 9. POST: 댓글 삭제
    if (request.method === "POST" && apiPath === "/comments/delete") {
        try {
            const data = await request.json();
            const { id, uid, role } = data;
            if (!id || !uid) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            // 댓글 작성자이거나 관리자(admin)인지 확인
            const comment = await env.DB.prepare("SELECT uid FROM video_comments WHERE id = ?").bind(id).first();
            if (!comment) {
                return new Response(JSON.stringify({ error: "Comment not found" }), { status: 404, headers: corsHeaders });
            }

            if (comment.uid !== uid && role !== 'admin') {
                return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 403, headers: corsHeaders });
            }

            await env.DB.prepare("DELETE FROM video_comments WHERE id = ?").bind(id).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 10. GET: 좋아요 정보 조회
    if (request.method === "GET" && apiPath === "/likes") {
        const episode = url.searchParams.get("episode");
        const uid = url.searchParams.get("uid");
        if (!episode) return new Response(JSON.stringify({ error: "Missing episode parameter" }), { status: 400, headers: corsHeaders });
        try {
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS video_likes (
                    episode_num INTEGER NOT NULL,
                    uid TEXT NOT NULL,
                    PRIMARY KEY (episode_num, uid)
                )
            `).run();

            // 총 좋아요 개수
            const countResult = await env.DB.prepare("SELECT COUNT(*) as count FROM video_likes WHERE episode_num = ?").bind(episode).first();
            const totalLikes = countResult ? countResult.count : 0;

            // 내가 좋아요를 눌렀는지 여부
            let userLiked = false;
            if (uid) {
                const likedResult = await env.DB.prepare("SELECT 1 FROM video_likes WHERE episode_num = ? AND uid = ?").bind(episode, uid).first();
                userLiked = !!likedResult;
            }

            return new Response(JSON.stringify({ count: totalLikes, liked: userLiked }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 11. POST: 좋아요 토글
    if (request.method === "POST" && apiPath === "/likes") {
        try {
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS video_likes (
                    episode_num INTEGER NOT NULL,
                    uid TEXT NOT NULL,
                    PRIMARY KEY (episode_num, uid)
                )
            `).run();

            const data = await request.json();
            const { episode_num, uid } = data;
            if (!episode_num || !uid) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            // 기 등록 여부 확인
            const existing = await env.DB.prepare("SELECT 1 FROM video_likes WHERE episode_num = ? AND uid = ?").bind(episode_num, uid).first();
            if (existing) {
                // 이미 존재하면 삭제 (좋아요 취소)
                await env.DB.prepare("DELETE FROM video_likes WHERE episode_num = ? AND uid = ?").bind(episode_num, uid).run();
                return new Response(JSON.stringify({ success: true, liked: false }), { headers: corsHeaders });
            } else {
                // 없으면 추가
                await env.DB.prepare("INSERT INTO video_likes (episode_num, uid) VALUES (?, ?)").bind(episode_num, uid).run();
                return new Response(JSON.stringify({ success: true, liked: true }), { headers: corsHeaders });
            }
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 12. GET: 커뮤니티 게시글 목록 조회
    if (request.method === "GET" && apiPath === "/community/posts") {
        try {
            // 게시글과 댓글 수, avatar를 한 번에 조회
            const { results: posts } = await env.DB.prepare(`
                SELECT 
                    p.id, 
                    p.uid, 
                    p.author, 
                    p.title, 
                    p.content,
                    p.image,
                    p.images,
                    p.videos,
                    strftime('%Y-%m-%dT%H:%M:%SZ', p.created_at) as created_at,
                    u.avatar,
                    COUNT(c.id) as comment_count
                FROM community_posts p
                LEFT JOIN users u ON p.uid = u.uid
                LEFT JOIN community_comments c ON c.post_id = p.id
                GROUP BY p.id
                ORDER BY p.created_at DESC
                LIMIT 100
            `).all();
            
            return new Response(JSON.stringify(posts), { headers: corsHeaders });
        } catch (err) {
            console.error('[API ERROR]', err);
            return new Response(JSON.stringify({ error: err.message, stack: err.stack }), { status: 500, headers: corsHeaders });
        }
    }

    // 13. POST: 커뮤니티 게시글 작성
    if (request.method === "POST" && apiPath === "/community/posts") {
        try {
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS community_posts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    uid TEXT NOT NULL,
                    author TEXT NOT NULL,
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    image TEXT,
                    images TEXT,
                    videos TEXT,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `).run();
            
            // images와 videos 컬럼 추가 (없는 경우에만)
            try {
                await env.DB.prepare(`ALTER TABLE community_posts ADD COLUMN images TEXT`).run();
            } catch (e) {
                // 이미 존재하면 무시
            }
            try {
                await env.DB.prepare(`ALTER TABLE community_posts ADD COLUMN videos TEXT`).run();
            } catch (e) {
                // 이미 존재하면 무시
            }

            const data = await request.json();
            const { uid, author, title, content, image, images, videos } = data;
            if (!uid || !author || !title || !content) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            await env.DB.prepare("INSERT INTO community_posts (uid, author, title, content, image, images, videos) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(uid, author, title, content, image || null, images || null, videos || null).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 14. POST: 커뮤니티 게시글 삭제
    if (request.method === "POST" && apiPath === "/community/posts/delete") {
        try {
            const data = await request.json();
            const { id, uid, role } = data;
            if (!id || !uid) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            const post = await env.DB.prepare("SELECT uid FROM community_posts WHERE id = ?").bind(id).first();
            if (!post) {
                return new Response(JSON.stringify({ error: "Post not found" }), { status: 404, headers: corsHeaders });
            }

            if (post.uid !== uid && role !== 'admin') {
                return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 403, headers: corsHeaders });
            }

            await env.DB.prepare("DELETE FROM community_comments WHERE post_id = ?").bind(id).run();
            await env.DB.prepare("DELETE FROM community_posts WHERE id = ?").bind(id).run();
            
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 15. GET: 특정 게시글 댓글 조회
    if (request.method === "GET" && apiPath === "/community/comments") {
        const postId = url.searchParams.get("post_id");
        if (!postId) return new Response(JSON.stringify({ error: "Missing post_id parameter" }), { status: 400, headers: corsHeaders });
        try {
            const { results } = await env.DB.prepare(`
                SELECT 
                    c.id, 
                    c.post_id, 
                    c.uid, 
                    c.author, 
                    c.content,
                    c.parent_id,
                    strftime('%Y-%m-%dT%H:%M:%SZ', c.created_at) as created_at,
                    u.avatar
                FROM community_comments c
                LEFT JOIN users u ON c.uid = u.uid
                WHERE c.post_id = ? 
                ORDER BY COALESCE(c.parent_id, c.id), c.created_at ASC
            `).bind(postId).all();
            
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 16. POST: 특정 게시글 댓글 작성
    if (request.method === "POST" && apiPath === "/community/comments") {
        try {
            const data = await request.json();
            const { post_id, uid, author, content, parent_id } = data;
            if (!post_id || !uid || !author || !content) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            await env.DB.prepare("INSERT INTO community_comments (post_id, uid, author, content, parent_id) VALUES (?, ?, ?, ?, ?)").bind(post_id, uid, author, content, parent_id || null).run();
            
            // 게시글 작성자에게 알림 전송 (자기 댓글 제외)
            try {
                const post = await env.DB.prepare("SELECT uid, title FROM community_posts WHERE id = ?").bind(post_id).first();
                if (post && post.uid !== uid) {
                    const shortTitle = post.title.length > 20 ? post.title.substring(0, 20) + '...' : post.title;
                    await env.DB.prepare(`
                        INSERT INTO notifications (recipient_uid, sender_uid, sender_name, type, content, link)
                        VALUES (?, ?, ?, 'comment', ?, ?)
                    `).bind(
                        post.uid,
                        uid,
                        author,
                        `${author}님이 "${shortTitle}" 글에 댓글을 남겼습니다`,
                        `/post.html?id=${post_id}`
                    ).run();
                }
            } catch (e) {
                console.error('게시글 작성자 알림 실패:', e);
            }
            
            // 답글인 경우 원댓글 작성자에게 알림 (자기 답글, 게시글 작성자 중복 제외)
            if (parent_id) {
                try {
                    const parentComment = await env.DB.prepare("SELECT uid FROM community_comments WHERE id = ?").bind(parent_id).first();
                    
                    if (parentComment && parentComment.uid !== uid && parentComment.uid !== post?.uid) {
                        const shortTitle = post?.title ? (post.title.length > 20 ? post.title.substring(0, 20) + '...' : post.title) : '게시글';
                        
                        await env.DB.prepare(`
                            INSERT INTO notifications (recipient_uid, sender_uid, sender_name, type, content, link)
                            VALUES (?, ?, ?, 'reply', ?, ?)
                        `).bind(
                            parentComment.uid,
                            uid,
                            author,
                            `${author}님이 "${shortTitle}" 댓글에 답글을 남겼습니다`,
                            `/post.html?id=${post_id}`
                        ).run();
                    }
                } catch (e) {
                    console.error('답글 알림 실패:', e);
                }
            }
            
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 17. POST: 특정 게시글 댓글 삭제
    if (request.method === "POST" && apiPath === "/community/comments/delete") {
        try {
            const data = await request.json();
            const { id, uid, role } = data;
            if (!id || !uid) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            const comment = await env.DB.prepare("SELECT uid FROM community_comments WHERE id = ?").bind(id).first();
            if (!comment) {
                return new Response(JSON.stringify({ error: "Comment not found" }), { status: 404, headers: corsHeaders });
            }

            if (comment.uid !== uid && role !== 'admin') {
                return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 403, headers: corsHeaders });
            }

            await env.DB.prepare("DELETE FROM community_comments WHERE id = ?").bind(id).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // 18. GET: 알림 목록 조회
    if (request.method === "GET" && apiPath === "/notifications") {
        const uid = url.searchParams.get("uid");
        if (!uid) return new Response(JSON.stringify({ error: "Missing uid parameter" }), { status: 400, headers: corsHeaders });
        
        try {
            const { results } = await env.DB.prepare(`
                SELECT * FROM notifications 
                WHERE recipient_uid = ? 
                AND datetime(created_at) > datetime('now', '-30 days')
                ORDER BY created_at DESC 
                LIMIT 50
            `).bind(uid).all();
            
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }
    
    // 19. POST: 알림 읽음 처리
    if (request.method === "POST" && apiPath === "/notifications/read") {
        try {
            const data = await request.json();
            const { id, uid } = data;
            if (!id || !uid) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }
            
            // 본인의 알림만 읽음 처리
            await env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_uid = ?").bind(id, uid).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }
    
    // 20. POST: 모든 알림 읽음 처리
    if (request.method === "POST" && apiPath === "/notifications/read-all") {
        try {
            const data = await request.json();
            const { uid } = data;
            if (!uid) {
                return new Response(JSON.stringify({ error: "Missing uid" }), { status: 400, headers: corsHeaders });
            }
            
            await env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE recipient_uid = ?").bind(uid).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }
    
    // 21. GET: 읽지 않은 알림 개수
    if (request.method === "GET" && apiPath === "/notifications/unread-count") {
        const uid = url.searchParams.get("uid");
        if (!uid) return new Response(JSON.stringify({ error: "Missing uid parameter" }), { status: 400, headers: corsHeaders });
        
        try {
            const result = await env.DB.prepare("SELECT COUNT(*) as count FROM notifications WHERE recipient_uid = ? AND is_read = 0").bind(uid).first();
            return new Response(JSON.stringify({ count: result ? result.count : 0 }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }
    
    // 22. POST: 관리자 문의
    if (request.method === "POST" && apiPath === "/contact") {
        try {
            // 문의 테이블 생성
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS contact_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    uid TEXT NOT NULL,
                    author TEXT NOT NULL,
                    message TEXT NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `).run();
            
            const data = await request.json();
            const { uid, author, message } = data;
            if (!uid || !author || !message) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }
            
            await env.DB.prepare("INSERT INTO contact_messages (uid, author, message) VALUES (?, ?, ?)").bind(uid, author, message).run();
            
            // 관리자들에게 알림 생성
            const admins = await env.DB.prepare("SELECT uid FROM users WHERE role = 'admin'").all();
            for (const admin of admins.results) {
                const notificationContent = author + '님이 문의를 남겼습니다: ' + message.substring(0, 50) + '...';
                await env.DB.prepare("INSERT INTO notifications (recipient_uid, sender_uid, sender_name, type, content, link) VALUES (?, ?, ?, 'contact', ?, '/admin.html')")
                    .bind(admin.uid, uid, author, notificationContent)
                    .run();
            }
            
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // === 순서 관리 API ===
    // GET: 순서 정보 조회
    if (request.method === "GET" && apiPath === "/order") {
        try {
            // 테이블 생성
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS display_orders (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
            `).run();
            
            // 카테고리 순서 조회
            const categoryResult = await env.DB.prepare("SELECT value FROM display_orders WHERE key = 'category_orders'").first();
            const categoryOrders = categoryResult ? JSON.parse(categoryResult.value) : {};
            
            // 캐릭터 순서 조회
            const characterResult = await env.DB.prepare("SELECT value FROM display_orders WHERE key = 'character_orders'").first();
            const characterOrders = characterResult ? JSON.parse(characterResult.value) : {};
            
            return new Response(JSON.stringify({
                categoryOrders,
                characterOrders
            }), { headers: corsHeaders });
        } catch (err) {
            console.error('순서 정보 로드 오류:', err);
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }
    
    // POST: 순서 정보 저장
    if (request.method === "POST" && apiPath === "/order") {
        try {
            const { type, category, orders, secret } = await request.json();
            
            // 보안 확인
            if (secret !== "9889") {
                return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
            }
            
            // 테이블 생성
            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS display_orders (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
            `).run();
            
            if (type === 'category') {
                // 카테고리 순서 저장
                await env.DB.prepare(`
                    INSERT INTO display_orders (key, value)
                    VALUES ('category_orders', ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                `).bind(JSON.stringify(orders)).run();
                
                console.log('[순서 저장] 카테고리 순서 업데이트:', orders);
            } else if (type === 'character') {
                // 기존 캐릭터 순서 로드
                const result = await env.DB.prepare("SELECT value FROM display_orders WHERE key = 'character_orders'").first();
                const allOrders = result ? JSON.parse(result.value) : {};
                
                // 해당 카테고리의 순서 업데이트
                allOrders[category] = orders;
                
                // 저장
                await env.DB.prepare(`
                    INSERT INTO display_orders (key, value)
                    VALUES ('character_orders', ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                `).bind(JSON.stringify(allOrders)).run();
                
                console.log(`[순서 저장] "${category}" 캐릭터 순서 업데이트:`, orders);
            }
            
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            console.error('순서 저장 오류:', err);
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // === 만화 API ===

    // GET /api/manga/debug - R2 전체 파일 목록 확인 (디버깅용)
    if (request.method === "GET" && apiPath === "/manga/debug") {
        try {
            const files = [];
            let cursor = undefined;
            do {
                const listResult = await env.BUCKET.list({ limit: 100, cursor });
                files.push(...listResult.objects.map(o => o.key));
                cursor = listResult.truncated ? listResult.cursor : undefined;
            } while (cursor && files.length < 200); // 최대 200개까지만
            
            return new Response(JSON.stringify({ 
                total: files.length,
                files: files.slice(0, 50) // 처음 50개만 반환
            }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // GET /api/manga/chapters - 업로드된 화 번호 목록 (R2 직접 조회)
    if (request.method === "GET" && apiPath === "/manga/chapters") {
        try {
            const uploadedSet = new Set();
            // R2 버킷에서 만화 파일 목록 조회
            // 파일명 패턴: 
            // 1. "0101화 ~ 0200화/0101화.jpg" (폴더 구조)
            // 2. "0795화.jpg" (4자리 패딩)
            // 3. "1207.jpg" (패딩 없음)
            let cursor = undefined;
            let scanned = 0;
            do {
                const listResult = await env.BUCKET.list({ limit: 1000, cursor });
                for (const obj of listResult.objects) {
                    const key = obj.key;
                    scanned++;
                    
                    // 만화 관련 파일만 (characters/, avatars/ 등 제외)
                    if (key.startsWith('characters/') || key.startsWith('avatars/') || 
                        key.startsWith('gallery/') || key.startsWith('community/')) {
                        continue;
                    }
                    
                    const filename = key.split('/').pop(); // 마지막 파일명만
                    
                    // 패턴 1: 0101화.jpg 또는 0101화_a.jpg (4자리 + "화")
                    let match = filename.match(/^(\d{4})화(_[ab])?\.jpg$/);
                    if (match) {
                        uploadedSet.add(parseInt(match[1], 10));
                        continue;
                    }
                    
                    // 패턴 2: 1207.jpg 또는 1207_a.jpg (패딩 없음, 1~4자리 숫자)
                    match = filename.match(/^(\d{1,4})(_[ab])?\.jpg$/);
                    if (match) {
                        const num = parseInt(match[1], 10);
                        // 만화 화수 범위 (1~1300)만 감지
                        if (num >= 1 && num <= 1300) {
                            uploadedSet.add(num);
                        }
                        continue;
                    }
                }
                cursor = listResult.truncated ? listResult.cursor : undefined;
            } while (cursor);

            console.log('[Manga Chapters] 스캔:', scanned, '감지:', uploadedSet.size);
            return new Response(JSON.stringify([...uploadedSet].sort((a,b) => a-b)), { headers: corsHeaders });
        } catch (err) {
            console.error('[Manga Chapters Error]', err);
            return new Response(JSON.stringify([]), { headers: corsHeaders });
        }
    }

    // GET /api/manga/pages?chapter=N - 특정 화의 페이지 URL 목록
    if (request.method === "GET" && apiPath === "/manga/pages") {
        const chapter = parseInt(url.searchParams.get("chapter"));
        if (!chapter) return new Response(JSON.stringify({ error: "Missing chapter" }), { status: 400, headers: corsHeaders });
        try {
            const { results } = await env.DB.prepare(
                "SELECT page_num, url FROM manga_pages WHERE chapter = ? ORDER BY page_num ASC, url ASC"
            ).bind(chapter).all();
            if (results.length === 0) {
                return new Response(JSON.stringify([]), { status: 200, headers: corsHeaders });
            }
            // page_num이 같은 것들을 묶어서 반환 (0000_a, 0000_b → 같은 page_num)
            const grouped = [];
            const seen = new Map();
            for (const row of results) {
                if (!seen.has(row.page_num)) {
                    seen.set(row.page_num, { page_num: row.page_num, urls: [] });
                    grouped.push(seen.get(row.page_num));
                }
                seen.get(row.page_num).urls.push(row.url);
            }
            return new Response(JSON.stringify(grouped), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify([]), { headers: corsHeaders });
        }
    }

    // POST /api/manga/pages - 특정 화 페이지 URL 저장 (관리자 전용)
    if (request.method === "POST" && apiPath === "/manga/pages") {
        try {
            const { chapter, pages, secret } = await request.json();
            if (secret !== "9889") return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
            if (!chapter || !pages?.length) return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });

            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS manga_pages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    chapter INTEGER NOT NULL,
                    page_num INTEGER NOT NULL,
                    url TEXT NOT NULL,
                    UNIQUE(chapter, page_num, url)
                )
            `).run();

            await env.DB.prepare("DELETE FROM manga_pages WHERE chapter = ?").bind(chapter).run();

            // 파일명에서 page_num 추출: 0001.jpg → 1, 0001_a.jpg → 1, 0001_b.jpg → 1
            const parsePageNum = (p) => {
                if (p.page !== undefined) return p.page;
                const filename = p.url.split('/').pop().replace(/\.[^.]+$/, ''); // 확장자 제거
                const base = filename.split('_')[0]; // _a, _b 접미사 제거
                return parseInt(base, 10) || 0;
            };

            const stmt = env.DB.prepare("INSERT OR IGNORE INTO manga_pages (chapter, page_num, url) VALUES (?, ?, ?)");
            await env.DB.batch(pages.map(p => stmt.bind(chapter, parsePageNum(p), p.url)));

            return new Response(JSON.stringify({ success: true, count: pages.length }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // GET /api/manga/comments?chapter=N - 만화 댓글 조회
    if (request.method === "GET" && apiPath === "/manga/comments") {
        const chapter = parseInt(url.searchParams.get("chapter"));
        if (!chapter) return new Response(JSON.stringify({ error: "Missing chapter" }), { status: 400, headers: corsHeaders });
        try {
            const { results } = await env.DB.prepare(`
                SELECT
                    c.id, c.chapter, c.uid, c.author, c.content, c.parent_id,
                    strftime('%Y-%m-%dT%H:%M:%SZ', c.created_at) as created_at,
                    u.avatar
                FROM manga_comments c
                LEFT JOIN users u ON c.uid = u.uid
                WHERE c.chapter = ?
                ORDER BY COALESCE(c.parent_id, c.id), c.created_at ASC
            `).bind(chapter).all();
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify([]), { headers: corsHeaders });
        }
    }

    // POST /api/manga/comments - 만화 댓글 작성
    if (request.method === "POST" && apiPath === "/manga/comments") {
        try {
            const { chapter, uid, author, content, parent_id } = await request.json();
            if (!chapter || !uid || !author || !content) {
                return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });
            }

            await env.DB.prepare(`
                CREATE TABLE IF NOT EXISTS manga_comments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    chapter INTEGER NOT NULL,
                    uid TEXT NOT NULL,
                    author TEXT NOT NULL,
                    content TEXT NOT NULL,
                    parent_id INTEGER,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `).run();

            await env.DB.prepare(
                "INSERT INTO manga_comments (chapter, uid, author, content, parent_id) VALUES (?, ?, ?, ?, ?)"
            ).bind(chapter, uid, author, content, parent_id || null).run();

            // 답글 알림: 원댓글 작성자에게 (본인 제외)
            if (parent_id) {
                try {
                    const parent = await env.DB.prepare("SELECT uid FROM manga_comments WHERE id = ?").bind(parent_id).first();
                    if (parent && parent.uid !== uid) {
                        await env.DB.prepare(`
                            INSERT INTO notifications (recipient_uid, sender_uid, sender_name, type, content, link)
                            VALUES (?, ?, ?, 'reply', ?, ?)
                        `).bind(
                            parent.uid, uid, author,
                            `${author}님이 만화 ${chapter}화 댓글에 답글을 남겼습니다`,
                            `/manga.html?chapter=${chapter}`
                        ).run();
                    }
                } catch (e) { /* 알림 실패해도 댓글은 등록 */ }
            }

            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // POST /api/manga/comments/delete - 만화 댓글 삭제
    if (request.method === "POST" && apiPath === "/manga/comments/delete") {
        try {
            const { id, uid, role } = await request.json();
            if (!id || !uid) return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers: corsHeaders });

            const comment = await env.DB.prepare("SELECT uid FROM manga_comments WHERE id = ?").bind(id).first();
            if (!comment) return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: corsHeaders });
            if (comment.uid !== uid && role !== 'admin') {
                return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 403, headers: corsHeaders });
            }

            await env.DB.prepare("DELETE FROM manga_comments WHERE id = ?").bind(id).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // ===== 타임라인 API =====
    
    // GET /api/timeline/colors - 색상 목록 조회
    if (request.method === "GET" && apiPath === "/timeline/colors") {
        try {
            // order_index 컬럼이 없으면 추가
            try {
                await env.DB.prepare("ALTER TABLE timeline_colors ADD COLUMN order_index INTEGER DEFAULT 0").run();
            } catch (e) {
                // 이미 존재하면 무시
            }
            
            // order_index가 모두 0이면 created_at 순서로 재설정
            const { results: allColors } = await env.DB.prepare("SELECT name, hex, order_index FROM timeline_colors ORDER BY created_at").all();
            
            // order_index 업데이트가 필요한지 확인
            const needsReindex = allColors.every(c => c.order_index === 0 || c.order_index === null);
            if (needsReindex && allColors.length > 0) {
                for (let i = 0; i < allColors.length; i++) {
                    await env.DB.prepare("UPDATE timeline_colors SET order_index = ? WHERE name = ?").bind(i + 1, allColors[i].name).run();
                }
            }
            
            const { results } = await env.DB.prepare("SELECT name, hex, order_index FROM timeline_colors ORDER BY order_index, created_at").all();
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            console.error('Colors API error:', err);
            return new Response(JSON.stringify([]), { headers: corsHeaders });
        }
    }

    // POST /api/timeline/colors - 색상 추가
    if (request.method === "POST" && apiPath === "/timeline/colors") {
        try {
            const { name, hex } = await request.json();
            if (!name || !hex) {
                return new Response(JSON.stringify({ error: "Missing name or hex" }), { status: 400, headers: corsHeaders });
            }
            
            // 마지막 order_index 가져오기
            const lastOrder = await env.DB.prepare("SELECT MAX(order_index) as max_order FROM timeline_colors").first();
            const newOrder = (lastOrder?.max_order || 0) + 1;
            
            await env.DB.prepare("INSERT OR REPLACE INTO timeline_colors (name, hex, order_index) VALUES (?, ?, ?)").bind(name, hex, newOrder).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }
    
    // POST /api/timeline/colors/order - 색상 순서 변경
    if (request.method === "POST" && apiPath === "/timeline/colors/order") {
        try {
            const { name, order_index } = await request.json();
            if (!name || order_index === undefined) {
                return new Response(JSON.stringify({ error: "Missing name or order_index" }), { status: 400, headers: corsHeaders });
            }
            
            await env.DB.prepare("UPDATE timeline_colors SET order_index = ? WHERE name = ?").bind(order_index, name).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // DELETE /api/timeline/colors/:name - 색상 삭제
    if (request.method === "DELETE" && apiPath.startsWith("/timeline/colors/")) {
        try {
            const name = decodeURIComponent(apiPath.split("/").pop());
            await env.DB.prepare("DELETE FROM timeline_colors WHERE name = ?").bind(name).run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // GET /api/migrate-content - timeline_content를 timeline_episodes.notes로 마이그레이션
    if (request.method === "GET" && apiPath === "/migrate-content") {
        try {
            // timeline_content 테이블 존재 확인
            const { results: contentData } = await env.DB.prepare(`
                SELECT type, episode_num, content FROM timeline_content
            `).all();
            
            let migratedCount = 0;
            for (const row of contentData) {
                // timeline_episodes에 notes 업데이트
                await env.DB.prepare(`
                    UPDATE timeline_episodes 
                    SET notes = ? 
                    WHERE type = ? AND episode_num = ?
                `).bind(row.content, row.type, row.episode_num).run();
                migratedCount++;
            }
            
            return new Response(JSON.stringify({ 
                success: true, 
                migrated: migratedCount,
                message: `${migratedCount}개의 에피소드 내용을 마이그레이션했습니다.`
            }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ 
                error: err.message,
                hint: "timeline_content 테이블이 없거나 데이터가 없을 수 있습니다."
            }), { status: 500, headers: corsHeaders });
        }
    }

    // GET /api/character-episodes - 특정 캐릭터가 등장한 에피소드 목록
    if (request.method === "GET" && apiPath === "/character-episodes") {
        try {
            const url = new URL(request.url);
            const characterId = url.searchParams.get('character_id');
            const role = url.searchParams.get('role'); // 'main' 또는 'supporting'
            
            if (!characterId) {
                return new Response(JSON.stringify({ error: "Missing character_id" }), { status: 400, headers: corsHeaders });
            }
            
            let query = `
                SELECT e.type, e.episode_num, e.title, ec.role
                FROM episode_characters ec
                JOIN timeline_episodes e ON ec.episode_id = e.id
                WHERE ec.character_id = ?
            `;
            
            if (role) {
                query += ` AND ec.role = ?`;
            }
            
            query += ` ORDER BY e.type, e.episode_num`;
            
            const stmt = env.DB.prepare(query);
            const { results } = role ? await stmt.bind(characterId, role).all() : await stmt.bind(characterId).all();
            
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify([]), { headers: corsHeaders });
        }
    }

    // GET /api/timeline/episodes - 에피소드 목록 조회
    if (request.method === "GET" && apiPath === "/timeline/episodes") {
        try {
            const url = new URL(request.url);
            const typeFilter = url.searchParams.get('type'); // 'manga' 또는 'anime' 필터
            
            let query = `
                SELECT e.id, e.type, e.episode_num, e.title, e.color, e.notes,
                    GROUP_CONCAT(CASE WHEN ec.role = 'main' THEN ec.character_id END) as main_characters,
                    GROUP_CONCAT(CASE WHEN ec.role = 'supporting' THEN ec.character_id END) as supporting_characters
                FROM timeline_episodes e
                LEFT JOIN episode_characters ec ON e.id = ec.episode_id
            `;
            
            if (typeFilter) {
                query += ` WHERE e.type = ?`;
            }
            
            query += ` GROUP BY e.id ORDER BY e.type, e.episode_num`;
            
            const stmt = env.DB.prepare(query);
            const { results } = typeFilter ? await stmt.bind(typeFilter).all() : await stmt.all();
            
            // JSON 배열로 변환
            const episodes = results.map(ep => ({
                ...ep,
                main_characters: ep.main_characters ? ep.main_characters.split(',') : [],
                supporting_characters: ep.supporting_characters ? ep.supporting_characters.split(',') : []
            }));
            
            return new Response(JSON.stringify(episodes), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify([]), { headers: corsHeaders });
        }
    }

    // POST /api/timeline/episodes - 에피소드 저장
    if (request.method === "POST" && apiPath === "/timeline/episodes") {
        try {
            const { type, episode_num, title, color, notes, main_characters, supporting_characters } = await request.json();
            if (!type || !episode_num) {
                return new Response(JSON.stringify({ error: "Missing type or episode_num" }), { status: 400, headers: corsHeaders });
            }

            // title 컬럼 추가 (없으면)
            try {
                await env.DB.prepare(`ALTER TABLE timeline_episodes ADD COLUMN title TEXT`).run();
            } catch (e) {
                // 이미 존재하면 무시
            }

            // 에피소드 저장
            await env.DB.prepare(`
                INSERT INTO timeline_episodes (type, episode_num, title, color, notes)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(type, episode_num) DO UPDATE SET
                    title = excluded.title,
                    color = excluded.color,
                    notes = excluded.notes,
                    updated_at = CURRENT_TIMESTAMP
            `).bind(type, episode_num, title || null, color || null, notes || null).run();

            // 에피소드 ID 조회
            const episode = await env.DB.prepare("SELECT id FROM timeline_episodes WHERE type = ? AND episode_num = ?").bind(type, episode_num).first();
            const episodeId = episode.id;

            // 기존 캐릭터 관계 삭제
            await env.DB.prepare("DELETE FROM episode_characters WHERE episode_id = ?").bind(episodeId).run();

            // 주연 캐릭터 추가
            if (main_characters && main_characters.length > 0) {
                for (const charId of main_characters) {
                    await env.DB.prepare("INSERT INTO episode_characters (episode_id, character_id, role) VALUES (?, ?, 'main')").bind(episodeId, charId).run();
                }
            }

            // 조연 캐릭터 추가
            if (supporting_characters && supporting_characters.length > 0) {
                for (const charId of supporting_characters) {
                    await env.DB.prepare("INSERT INTO episode_characters (episode_id, character_id, role) VALUES (?, ?, 'supporting')").bind(episodeId, charId).run();
                }
            }

            // 주연 캐릭터의 인포박스 업데이트 (주요 등장화)
            if (main_characters && main_characters.length > 0) {
                for (const charId of main_characters) {
                    try {
                        // 캐릭터 문서 조회
                        const char = await env.DB.prepare("SELECT custom_info FROM wiki_pages WHERE title = ?").bind(charId).first();
                        if (char) {
                            let customInfo = [];
                            try {
                                customInfo = char.custom_info ? JSON.parse(char.custom_info) : [];
                            } catch (e) {}

                            // 주요 등장화 찾기
                            let appearanceIndex = customInfo.findIndex(item => item.key === '주요 등장화');
                            
                            // 모든 주연 에피소드 조회
                            const { results: mainEpisodes } = await env.DB.prepare(`
                                SELECT e.type, e.episode_num
                                FROM episode_characters ec
                                JOIN timeline_episodes e ON ec.episode_id = e.id
                                WHERE ec.character_id = ? AND ec.role = 'main'
                                ORDER BY e.type, e.episode_num
                            `).bind(charId).all();

                            // 에피소드 번호 목록 생성
                            const episodeNumbers = mainEpisodes.map(ep => ep.episode_num).join(', ');

                            if (appearanceIndex >= 0) {
                                // 기존 항목 업데이트
                                customInfo[appearanceIndex].value = episodeNumbers;
                            } else {
                                // 새 항목 추가
                                customInfo.push({ key: '주요 등장화', value: episodeNumbers });
                            }

                            // 캐릭터 문서 업데이트
                            await env.DB.prepare("UPDATE wiki_pages SET custom_info = ? WHERE title = ?").bind(JSON.stringify(customInfo), charId).run();
                        }
                    } catch (e) {
                        console.error('캐릭터 인포박스 업데이트 실패:', charId, e);
                    }
                }
            }

            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // GET /api/timeline/content - 타임라인 콘텐츠 조회
    if (request.method === "GET" && apiPath === "/timeline/content") {
        try {
            const result = await env.DB.prepare("SELECT content FROM timeline_content WHERE id = 1").first();
            return new Response(JSON.stringify({ content: result?.content || '' }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ content: '' }), { headers: corsHeaders });
        }
    }

    // POST /api/timeline/content - 타임라인 콘텐츠 저장
    if (request.method === "POST" && apiPath === "/timeline/content") {
        try {
            const { content } = await request.json();
            await env.DB.prepare("INSERT OR REPLACE INTO timeline_content (id, content, updated_at) VALUES (1, ?, CURRENT_TIMESTAMP)").bind(content || '').run();
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
        }
    }

    // GET /api/characters/list - 캐릭터 목록 조회 (타임라인용)
    if (request.method === "GET" && apiPath === "/characters/list") {
        try {
            const { results } = await env.DB.prepare("SELECT title as id, name as name_ko, category FROM wiki_pages WHERE category = '캐릭터' ORDER BY name").all();
            return new Response(JSON.stringify(results), { headers: corsHeaders });
        } catch (err) {
            return new Response(JSON.stringify([]), { headers: corsHeaders });
        }
    }

    // 404: Not Found
    return new Response(JSON.stringify({ error: "Not Found" }), { status: 404, headers: corsHeaders });
}
