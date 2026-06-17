const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');

const app = express();
app.use(cors());
app.use(express.json());

// роздача сайту з папки public (index.html, shop.html, login.html ...)
app.use(express.static(path.join(__dirname, 'public')));

// підключення до MySQL
const db = mysql.createConnection({
    host: '127.0.1.17',
    user: 'root',
    password: '',
    database: 'vectorblade',
    port: 3306
});

db.connect((err) => {
    if (err) {
        console.error('MySQL connection error:', err);
        return;
    }
    console.log('Connected to MySQL!');
});

// базова ціна HP; реальна ціна = HP_BASE_PRICE * 2^extra_hp
const HP_BASE_PRICE = 1000;

// ============================================================
//  СТВОРЕННЯ ТАБЛИЦЬ ПРИ СТАРТІ
// ============================================================

db.query(`CREATE TABLE IF NOT EXISTS users (
    username VARCHAR(32) PRIMARY KEY,
    password VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)`, (err) => {
    if (err) console.error('users table error:', err);
    else console.log('users table ready');
});

db.query(`CREATE TABLE IF NOT EXISTS achievements (
    id INT NOT NULL AUTO_INCREMENT,
    username VARCHAR(32) NOT NULL,
    code VARCHAR(32) NOT NULL,
    unlocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_user_ach (username, code)
)`, (err) => {
    if (err) console.error('achievements table error:', err);
    else console.log('achievements table ready');
});

db.query(`CREATE TABLE IF NOT EXISTS user_profiles (
    username VARCHAR(32) NOT NULL PRIMARY KEY,
    xp INT NOT NULL DEFAULT 0,
    player_level INT NOT NULL DEFAULT 1,
    total_score BIGINT NOT NULL DEFAULT 0,
    best_score INT NOT NULL DEFAULT 0,
    best_streak INT NOT NULL DEFAULT 0,
    games_played INT NOT NULL DEFAULT 0,
    total_slices INT NOT NULL DEFAULT 0,
    last_login TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    coins BIGINT NOT NULL DEFAULT 0,
    extra_hp INT NOT NULL DEFAULT 0
)`, (err) => {
    if (err) console.error('user_profiles error:', err);
    else console.log('user_profiles ready');
});

// user_settings — без ui_language
db.query(`CREATE TABLE IF NOT EXISTS user_settings (
    username VARCHAR(32) NOT NULL PRIMARY KEY,
    theme ENUM('dark','space','sunset') NOT NULL DEFAULT 'dark',
    show_fps TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`, (err) => {
    if (err) console.error('user_settings error:', err);
    else console.log('user_settings ready');
});

db.query(`CREATE TABLE IF NOT EXISTS achievement_defs (
    code VARCHAR(32) NOT NULL PRIMARY KEY,
    title VARCHAR(64) NOT NULL,
    description VARCHAR(255) NOT NULL,
    condition_type ENUM('score','streak','games','slices','total_score') NOT NULL,
    condition_value INT NOT NULL,
    xp_reward INT NOT NULL DEFAULT 0,
    hidden TINYINT(1) NOT NULL DEFAULT 0
)`, (err) => {
    if (err) console.error('achievement_defs error:', err);
    else {
        console.log('achievement_defs ready');
        db.query(`INSERT IGNORE INTO achievement_defs
            (code, title, description, condition_type, condition_value, xp_reward, hidden) VALUES
            ('SCORE_1000','Тысячник','1000 очков за забег','score',1000,100,0),
            ('STREAK_100','Без промаха','Серия из 100 разрезов','streak',100,150,0),
            ('GAMES_50','Завсегдатай','Сыграй 50 игр','games',50,200,0),
            ('SLICER_10K','Мясник','Разрежь 10000 фигур всего','slices',10000,300,0),
            ('SCORE_5000','Легенда','5000 очков за забег','score',5000,500,1)`);
    }
});

// таблиці магазину
db.query(`CREATE TABLE IF NOT EXISTS shop_items (
    code VARCHAR(32) PRIMARY KEY,
    title VARCHAR(64) NOT NULL,
    description VARCHAR(255),
    price INT NOT NULL,
    item_type ENUM('hp','background') NOT NULL
)`, (err) => {
    if (err) console.error('shop_items error:', err);
    else {
        console.log('shop_items ready');
        db.query(`INSERT IGNORE INTO shop_items (code, title, description, price, item_type) VALUES
            ('EXTRA_HP','Додаткове HP','+1 життя на старті забігу (ціна росте з кожною покупкою)',1000,'hp'),
            ('BG_SPACE','Фон «Космос»','Космічна тема для гри',10000,'background'),
            ('BG_SUNSET','Фон «Захід»','Тема із заходом сонця',15000,'background')`);
    }
});

db.query(`CREATE TABLE IF NOT EXISTS owned_items (
    username VARCHAR(32) NOT NULL,
    item_code VARCHAR(32) NOT NULL,
    bought_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (username, item_code)
)`, (err) => {
    if (err) console.error('owned_items error:', err);
    else console.log('owned_items ready');
});

// ============================================================
//  SCORES
// ============================================================

app.post('/score', (req, res) => {
    const { name, score } = req.body;
    const maxStreak = req.body.maxStreak || 0;
    const slices    = req.body.slices    || 0;
    if (!name || score === undefined)
        return res.status(400).json({ error: 'name and score required' });

    db.query('INSERT INTO scores (name, score) VALUES (?, ?)', [name, score], (err, result) => {
        if (err) {
            console.error('Query error:', err);
            return res.status(500).json({ error: 'db error' });
        }

        db.query('INSERT IGNORE INTO user_profiles (username) VALUES (?)', [name], () => {
            db.query(`UPDATE user_profiles SET
                games_played = games_played + 1,
                total_score  = total_score + ?,
                total_slices = total_slices + ?,
                coins        = coins + ?,
                best_score   = GREATEST(best_score, ?),
                best_streak  = GREATEST(best_streak, ?),
                xp           = xp + ?,
                player_level = FLOOR(SQRT((xp + ?) / 100)) + 1,
                last_login   = NOW()
                WHERE username = ?`,
                [score, slices, score, score, maxStreak, score, score, name], (err2) => {
                    if (err2) console.error('profile update error:', err2);

                    db.query(`INSERT IGNORE INTO achievements (username, code)
                        SELECT ?, d.code FROM achievement_defs d
                        LEFT JOIN user_profiles p ON p.username = ?
                        WHERE
                          (d.condition_type='games'       AND p.games_played >= d.condition_value) OR
                          (d.condition_type='slices'      AND p.total_slices >= d.condition_value) OR
                          (d.condition_type='total_score' AND p.total_score  >= d.condition_value) OR
                          (d.condition_type='score'       AND ? >= d.condition_value) OR
                          (d.condition_type='streak'      AND ? >= d.condition_value)`,
                        [name, name, score, maxStreak], (err3) => {
                            if (err3) console.error('achievement grant error:', err3);
                            res.json({ success: true, id: result.insertId });
                        });
                });
        });
    });
});

app.get('/scores', (req, res) => {
    db.query('SELECT name, score, created_at FROM scores ORDER BY score DESC LIMIT 10', (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows);
    });
});

app.get('/scores/:name', (req, res) => {
    db.query(`SELECT score, created_at FROM scores
              WHERE name = ? ORDER BY created_at DESC LIMIT 10`,
        [req.params.name], (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows.reverse());
    });
});

// ============================================================
//  PROFILE
// ============================================================

app.get('/profile/:name', (req, res) => {
    db.query('SELECT * FROM user_profiles WHERE username = ?', [req.params.name], (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows[0] || {
            username: req.params.name,
            xp: 0, player_level: 1, total_score: 0,
            best_score: 0, best_streak: 0, games_played: 0, total_slices: 0,
            coins: 0, extra_hp: 0
        });
    });
});

// ============================================================
//  SETTINGS — без ui_language
// ============================================================

app.get('/settings/:name', (req, res) => {
    db.query('SELECT username, theme, show_fps FROM user_settings WHERE username = ?',
        [req.params.name], (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows[0] || {
            username: req.params.name,
            theme: 'dark',
            show_fps: 0
        });
    });
});

app.post('/settings', (req, res) => {
    const { username } = req.body;
    if (!username)
        return res.status(400).json({ ok: false, error: 'username required' });

    const theme = ['dark', 'space', 'sunset'].includes(req.body.theme) ? req.body.theme : 'dark';
    const fps   = req.body.show_fps ? 1 : 0;

    db.query(`INSERT INTO user_settings (username, theme, show_fps)
              VALUES (?, ?, ?)
              ON DUPLICATE KEY UPDATE
                theme    = VALUES(theme),
                show_fps = VALUES(show_fps)`,
        [username, theme, fps], (err) => {
            if (err) return res.status(500).json({ ok: false, error: 'db error' });
            res.json({ ok: true });
        });
});

// ============================================================
//  AUTH
// ============================================================

app.post('/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password)
        return res.status(400).json({ ok: false, error: 'username and password required' });

    db.query('SELECT password FROM users WHERE username = ?', [username], (err, rows) => {
        if (err) return res.status(500).json({ ok: false, error: 'db error' });

        // --- НОВИЙ КОРИСТУВАЧ: реєстрація з хешем ---
        if (rows.length === 0) {
            bcrypt.hash(password, 10, (hErr, hash) => {
                if (hErr) return res.status(500).json({ ok: false, error: 'hash error' });

                db.query('INSERT INTO users (username, password) VALUES (?, ?)',
                    [username, hash], (err2) => {
                        if (err2) {
                            if (err2.code === 'ER_DUP_ENTRY')
                                return res.json({ ok: false, error: 'try again' });
                            return res.status(500).json({ ok: false, error: 'db error' });
                        }
                        db.query('INSERT IGNORE INTO user_profiles (username) VALUES (?)', [username]);
                        db.query('INSERT IGNORE INTO user_settings (username) VALUES (?)', [username]);
                        res.json({ ok: true, registered: true });
                    });
            });
            return;
        }

        // --- ІСНУЮЧИЙ КОРИСТУВАЧ ---
        const stored = rows[0].password;

        // якщо пароль у базі — bcrypt-хеш (починається з $2)
        if (stored.startsWith('$2')) {
            bcrypt.compare(password, stored, (cErr, match) => {
                if (cErr) return res.status(500).json({ ok: false, error: 'hash error' });
                if (match) res.json({ ok: true });
                else res.json({ ok: false, error: 'wrong password' });
            });
        }
        // інакше — старий пароль відкритим текстом: звіряємо й одразу хешуємо
        else {
            if (stored === password) {
                // міграція на лету: перезаписуємо хешем
                bcrypt.hash(password, 10, (hErr, hash) => {
                    if (!hErr) {
                        db.query('UPDATE users SET password = ? WHERE username = ?',
                            [hash, username]);
                    }
                    res.json({ ok: true });
                });
            } else {
                res.json({ ok: false, error: 'wrong password' });
            }
        }
    });
});

// ============================================================
//  ACHIEVEMENTS
// ============================================================

app.post('/achievement', (req, res) => {
    const { username, code } = req.body;
    if (!username || !code)
        return res.status(400).json({ ok: false, error: 'username and code required' });

    db.query('INSERT IGNORE INTO achievements (username, code) VALUES (?, ?)',
        [username, code], (err, result) => {
        if (err) return res.status(500).json({ ok: false, error: 'db error' });
        res.json({ ok: true, isNew: result.affectedRows === 1 });
    });
});

app.get('/achievements/:name', (req, res) => {
    db.query(`SELECT a.code, a.unlocked_at, d.title, d.description, d.xp_reward
              FROM achievements a
              LEFT JOIN achievement_defs d ON d.code = a.code
              WHERE a.username = ?
              ORDER BY a.unlocked_at`,
        [req.params.name], (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows);
    });
});

app.get('/achievement_defs', (req, res) => {
    db.query('SELECT * FROM achievement_defs ORDER BY condition_value', (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows);
    });
});

// ============================================================
//  SESSIONS
// ============================================================

app.post('/session', (req, res) => {
    const { name, score } = req.body;
    const level  = req.body.level      || 1;
    const streak = req.body.maxStreak  || 0;
    const slices = req.body.slices     || 0;
    const bombs  = req.body.bombs      || 0;
    const dur    = req.body.duration   || 0;
    if (!name || score === undefined)
        return res.status(400).json({ error: 'name and score required' });

    db.query(`INSERT INTO game_sessions
        (username, score, level_reached, max_streak, objects_sliced, bombs_hit, duration_sec)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [name, score, level, streak, slices, bombs, dur], (err, result) => {
        if (err) return res.status(500).json({ error: 'db error' });

        db.query('INSERT INTO scores (name, score) VALUES (?, ?)', [name, score]);

        db.query('INSERT IGNORE INTO user_profiles (username) VALUES (?)', [name], () => {
            db.query(`UPDATE user_profiles SET
                games_played = games_played + 1,
                total_score  = total_score + ?,
                total_slices = total_slices + ?,
                coins        = coins + ?,
                best_score   = GREATEST(best_score, ?),
                best_streak  = GREATEST(best_streak, ?),
                xp           = xp + ?,
                player_level = FLOOR(SQRT((xp + ?) / 100)) + 1,
                last_login   = NOW()
                WHERE username = ?`,
                [score, slices, score, score, streak, score, score, name], () => {

                db.query(`INSERT IGNORE INTO achievements (username, code)
                    SELECT ?, d.code FROM achievement_defs d
                    LEFT JOIN user_profiles p ON p.username = ?
                    WHERE
                      (d.condition_type='games'       AND p.games_played >= d.condition_value) OR
                      (d.condition_type='slices'      AND p.total_slices >= d.condition_value) OR
                      (d.condition_type='total_score' AND p.total_score  >= d.condition_value) OR
                      (d.condition_type='score'       AND ? >= d.condition_value) OR
                      (d.condition_type='streak'      AND ? >= d.condition_value)`,
                    [name, name, score, streak], () => {
                        res.json({ success: true, id: result.insertId });
                    });
            });
        });
    });
});

app.get('/sessions/:name', (req, res) => {
    db.query(`SELECT score, level_reached, max_streak, objects_sliced, duration_sec, ended_at
              FROM game_sessions WHERE username = ?
              ORDER BY ended_at DESC LIMIT 20`,
        [req.params.name], (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows);
    });
});

// ============================================================
//  SHOP
// ============================================================

// каталог товарів
app.get('/shop', (req, res) => {
    db.query('SELECT * FROM shop_items', (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows);
    });
});

// що гравець уже придбав (фони)
app.get('/owned/:name', (req, res) => {
    db.query('SELECT item_code, bought_at FROM owned_items WHERE username = ?',
        [req.params.name], (err, rows) => {
        if (err) return res.status(500).json({ error: 'db error' });
        res.json(rows);
    });
});

// покупка
app.post('/buy', (req, res) => {
    const { username, code } = req.body;
    if (!username || !code)
        return res.status(400).json({ ok: false, error: 'username and code required' });

    db.query('SELECT * FROM shop_items WHERE code = ?', [code], (err, items) => {
        if (err) return res.status(500).json({ ok: false, error: 'db error' });
        if (items.length === 0)
            return res.json({ ok: false, error: 'item not found' });

        const item = items[0];

        db.query('SELECT coins, extra_hp FROM user_profiles WHERE username = ?',
            [username], (err2, profs) => {
            if (err2) return res.status(500).json({ ok: false, error: 'db error' });
            if (profs.length === 0)
                return res.json({ ok: false, error: 'profile not found' });

            const coins = Number(profs[0].coins);
            const extraHp = Number(profs[0].extra_hp);

            // -------- HP: ціна росте --------
            if (item.item_type === 'hp') {
                const price = HP_BASE_PRICE * Math.pow(2, extraHp);
                if (coins < price)
                    return res.json({ ok: false, error: 'not enough coins', price });

                db.query(`UPDATE user_profiles
                          SET coins = coins - ?, extra_hp = extra_hp + 1
                          WHERE username = ? AND coins >= ?`,
                    [price, username, price], (err3, result) => {
                    if (err3) return res.status(500).json({ ok: false, error: 'db error' });
                    if (result.affectedRows === 0)
                        return res.json({ ok: false, error: 'not enough coins' });
                    res.json({ ok: true, bought: 'EXTRA_HP', spent: price, extra_hp: extraHp + 1 });
                });
                return;
            }

            // -------- Фон: фікс ціна, один раз --------
            if (item.item_type === 'background') {
                db.query('SELECT 1 FROM owned_items WHERE username = ? AND item_code = ?',
                    [username, code], (errC, owned) => {
                    if (errC) return res.status(500).json({ ok: false, error: 'db error' });
                    if (owned.length > 0)
                        return res.json({ ok: false, error: 'already owned' });

                    if (coins < item.price)
                        return res.json({ ok: false, error: 'not enough coins', price: item.price });

                    db.query(`UPDATE user_profiles SET coins = coins - ?
                              WHERE username = ? AND coins >= ?`,
                        [item.price, username, item.price], (err4, result) => {
                        if (err4) return res.status(500).json({ ok: false, error: 'db error' });
                        if (result.affectedRows === 0)
                            return res.json({ ok: false, error: 'not enough coins' });

                        db.query('INSERT IGNORE INTO owned_items (username, item_code) VALUES (?, ?)',
                            [username, code], (err5) => {
                            if (err5) return res.status(500).json({ ok: false, error: 'db error' });
                            res.json({ ok: true, bought: code, spent: item.price });
                        });
                    });
                });
                return;
            }

            res.json({ ok: false, error: 'unknown item type' });
        });
    });
});

// ============================================================
//  START
// ============================================================
app.listen(3000, () => {
    console.log('Server running on http://localhost:3000');
});