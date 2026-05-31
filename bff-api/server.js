import express from 'express';
import pg from 'pg';
import dotenv from 'dotenv';
import cors from 'cors';

dotenv.config();

const { Pool } = pg;
const app = express();
const port = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('../frontend'));

// ── No-cache headers (fixes Safari caching on iPad) ──
app.use((req, res, next) => {
  // No cache for API endpoints AND HTML pages
  if (req.path.startsWith('/api/') || req.path.endsWith('.html') || req.path === '/') {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.set('ETag', 'false');
  }
  next();
});

// Database connection credentials
const pool = new Pool({
  user: 'saikumararigonda',
  host: 'localhost',
  database: 'SaiTech_Production_DB',
  port: 5432,
  password: '', // Leave empty for local Homebrew setup
});

// 1. Initial Database Handshake (Check terminal for this log)
pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error('❌ Database Connection Error:', err.stack);
  } else {
    console.log('✅ Database Handshake Successful:', res.rows[0].now);
  }
});

// 2. Status Route
app.get('/api/status', (_req, res) => {
  res.json({ status: 'BFF is Online', database: 'Connected' });
});

// 3. Health Check Route
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'healthy', database: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'unhealthy', error: err.message });
  }
});

// 4. Fetch Clients Route (The Data Bridge)
app.get('/api/clients', async (_req, res) => {
  try {
    // IMPORTANT: Note the table/column names from our 'pk_' architecture
    const result = await pool.query('SELECT * FROM clients');
    res.json(result.rows);
  } catch (err) {
    console.error('Database Error:', err.message);
    res.status(500).json({ error: 'Database connection failed' });
  }
});

app.listen(port, '0.0.0.0', () => {
  console.log(`🚀 Sai Tech BFF running at http://localhost:${port}`);
  console.log(`📱 On same WiFi, open: http://192.168.1.2:${port}/student.html`);
});
// Summary Statistics (enhanced with paidRevenue + overdueCount)
app.get('/api/stats', async (_req, res) => {
  try {
    const clientCount = await pool.query('SELECT COUNT(*) FROM clients');
    const projectCount = await pool.query("SELECT COUNT(*) FROM projects WHERE status = 'Active'");
    const pendingSum = await pool.query("SELECT SUM(billed_amount) FROM invoices WHERE payment_status = 'Pending'");
    const paidSum = await pool.query("SELECT SUM(billed_amount) FROM invoices WHERE payment_status = 'Paid'");
    const overdueCount = await pool.query("SELECT COUNT(*) FROM invoices WHERE payment_status = 'Overdue'");

    res.json({
      clients: clientCount.rows[0].count,
      activeProjects: projectCount.rows[0].count,
      pendingRevenue: pendingSum.rows[0].sum || 0,
      paidRevenue: paidSum.rows[0].sum || 0,
      overdueCount: overdueCount.rows[0].count,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Projects Route
app.get('/api/projects', async (_req, res) => {
  try {
    const result = await pool.query('SELECT * FROM projects ORDER BY status');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Invoices Route (most recent 10)
app.get('/api/invoices', async (_req, res) => {
  try {
    const result = await pool.query('SELECT * FROM invoices ORDER BY created_at DESC LIMIT 10');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Region Status Route
app.get('/api/region-status', (_req, res) => {
  res.json([
    { region: 'us-east-1',  label: 'US East',  flag: '🇺🇸', latency: 12,  status: 'online' },
    { region: 'us-west-2',  label: 'US West',  flag: '🇺🇸', latency: 47,  status: 'online' },
    { region: 'eu-west-1',  label: 'EU West',  flag: '🇪🇺', latency: 91,  status: 'online' },
    { region: 'ap-south-1', label: 'AP South', flag: '🇮🇳', latency: 138, status: 'online' },
  ]);
});

// ─── Student App: DB Init + Seeding ──────────────────────────────────────────

async function initStudentDB() {
  await pool.query(`CREATE TABLE IF NOT EXISTS students (
    id SERIAL PRIMARY KEY, name VARCHAR(100) NOT NULL, pin VARCHAR(4) NOT NULL,
    grade INTEGER DEFAULT 2, created_at TIMESTAMP DEFAULT NOW()
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS questions (
    id SERIAL PRIMARY KEY, topic VARCHAR(20), question_type VARCHAR(20),
    question_text TEXT, visual_data JSONB, options JSONB,
    correct_answer TEXT, difficulty INTEGER DEFAULT 1
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS sessions (
    id SERIAL PRIMARY KEY, student_id INTEGER REFERENCES students(id),
    topic VARCHAR(20), date DATE DEFAULT CURRENT_DATE,
    started_at TIMESTAMP DEFAULT NOW(), ended_at TIMESTAMP,
    time_spent_secs INTEGER DEFAULT 0, score INTEGER DEFAULT 0,
    total_questions INTEGER DEFAULT 0, completed BOOLEAN DEFAULT FALSE
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS session_answers (
    id SERIAL PRIMARY KEY, session_id INTEGER REFERENCES sessions(id),
    question_id INTEGER REFERENCES questions(id), answer_given TEXT,
    correct_answer TEXT, is_correct BOOLEAN, time_spent_secs INTEGER DEFAULT 0,
    answered_at TIMESTAMP DEFAULT NOW()
  )`);
  const { rows } = await pool.query('SELECT COUNT(*) FROM questions');
  if (parseInt(rows[0].count) === 0) await seedQuestions();

  // Expand time questions if below target (handles first run or upgrades)
  const timeRows = await pool.query("SELECT COUNT(*) FROM questions WHERE topic='time'");
  if (parseInt(timeRows.rows[0].count) < 50) {
    await pool.query('DELETE FROM session_answers WHERE question_id IN (SELECT id FROM questions WHERE topic=$1)', ['time']);
    await pool.query("DELETE FROM questions WHERE topic='time'");
    await seedTimeQuestions();
  }

  // Seed all new K5 Learning topics
  await seedAllTopics();

  console.log('✅ Student DB initialized');
}

async function seedQuestions() {
  const qs = [
    // Time
    ['time','clock','What time does the clock show?',{hours:3,minutes:0},['3:00','2:00','3:30','4:00'],'3:00'],
    ['time','clock','What time does the clock show?',{hours:6,minutes:30},['6:00','6:30','7:00','5:30'],'6:30'],
    ['time','clock','What time does the clock show?',{hours:1,minutes:15},['1:00','1:15','1:30','2:15'],'1:15'],
    ['time','clock','What time does the clock show?',{hours:9,minutes:0},['9:00','3:00','9:15','8:00'],'9:00'],
    ['time','clock','What time does the clock show?',{hours:12,minutes:0},['12:00','12:30','6:00','11:00'],'12:00'],
    ['time','clock','What time does the clock show?',{hours:4,minutes:30},['4:30','5:00','4:15','3:30'],'4:30'],
    ['time','clock','What time does the clock show?',{hours:7,minutes:0},['7:30','7:00','6:30','8:00'],'7:00'],
    ['time','clock','What time does the clock show?',{hours:2,minutes:45},['2:45','2:00','3:45','2:30'],'2:45'],
    // Calendar
    ['calendar','multiple_choice','What day of the week is April 1, 2026?',{month:4,year:2026,highlight:1},['Monday','Tuesday','Wednesday','Thursday'],'Wednesday'],
    ['calendar','multiple_choice','How many days are in a week?',null,['5','6','7','8'],'7'],
    ['calendar','multiple_choice','What day comes after Wednesday?',null,['Monday','Tuesday','Thursday','Friday'],'Thursday'],
    ['calendar','multiple_choice','What is the 4th month of the year?',null,['March','April','May','June'],'April'],
    ['calendar','multiple_choice','How many Sundays are in April 2026?',{month:4,year:2026,highlight:null},['3','4','5','6'],'4'],
    ['calendar','multiple_choice','What day comes before Friday?',null,['Wednesday','Thursday','Saturday','Monday'],'Thursday'],
    ['calendar','multiple_choice','How many months are in a year?',null,['10','11','12','13'],'12'],
    ['calendar','multiple_choice','What month comes after March?',null,['February','April','May','June'],'April'],
    // Money
    ['money','coins','How much money is shown?',{coins:[{type:'quarter',count:1}]},['20¢','25¢','30¢','50¢'],'25¢'],
    ['money','coins','How much money is shown?',{coins:[{type:'dime',count:2}]},['10¢','15¢','20¢','25¢'],'20¢'],
    ['money','coins','How much money is shown?',{coins:[{type:'quarter',count:1},{type:'dime',count:1}]},['30¢','35¢','40¢','45¢'],'35¢'],
    ['money','coins','How much money is shown?',{coins:[{type:'nickel',count:3}]},['10¢','15¢','20¢','25¢'],'15¢'],
    ['money','coins','How much money is shown?',{coins:[{type:'quarter',count:2}]},['25¢','50¢','75¢','$1.00'],'50¢'],
    ['money','coins','How much money is shown?',{coins:[{type:'quarter',count:1},{type:'nickel',count:2}]},['30¢','35¢','40¢','45¢'],'35¢'],
    ['money','coins','How much money is shown?',{coins:[{type:'penny',count:4}]},['1¢','2¢','4¢','5¢'],'4¢'],
    ['money','coins','How much money is shown?',{coins:[{type:'dime',count:1},{type:'nickel',count:1}]},['10¢','15¢','20¢','25¢'],'15¢'],
  ];
  for (const [topic, type, text, visual, options, answer] of qs) {
    await pool.query(
      'INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      [topic, type, text, JSON.stringify(visual), JSON.stringify(options), answer]
    );
  }
  console.log('✅ 24 questions seeded');
}

async function seedTimeQuestions() {
  const qs = [
    // ── Whole Hours ──
    ['clock','What time does the clock show?',{hours:1,minutes:0}, ['1:00','2:00','1:30','12:00'],'1:00'],
    ['clock','What time does the clock show?',{hours:5,minutes:0}, ['5:00','6:00','5:30','4:00'],'5:00'],
    ['clock','What time does the clock show?',{hours:8,minutes:0}, ['7:00','8:00','8:30','9:00'],'8:00'],
    ['clock','What time does the clock show?',{hours:10,minutes:0},['10:00','11:00','9:00','10:30'],'10:00'],
    ['clock','What time does the clock show?',{hours:11,minutes:0},['10:00','11:30','11:00','12:00'],'11:00'],
    ['clock','What time does the clock show?',{hours:6,minutes:0}, ['5:30','6:00','6:30','7:00'],'6:00'],
    ['clock','What time does the clock show?',{hours:3,minutes:0}, ['2:30','3:00','3:30','4:00'],'3:00'],
    ['clock','What time does the clock show?',{hours:9,minutes:0}, ['9:00','3:00','9:15','8:00'],'9:00'],
    ['clock','What time does the clock show?',{hours:12,minutes:0},['12:00','12:30','6:00','11:00'],'12:00'],
    // ── Half Hours ──
    ['clock','What time does the clock show?',{hours:1,minutes:30}, ['1:00','1:30','2:00','2:30'],'1:30'],
    ['clock','What time does the clock show?',{hours:3,minutes:30}, ['3:00','3:30','4:00','4:30'],'3:30'],
    ['clock','What time does the clock show?',{hours:5,minutes:30}, ['5:00','5:30','6:00','6:30'],'5:30'],
    ['clock','What time does the clock show?',{hours:6,minutes:30}, ['6:00','6:30','7:00','5:30'],'6:30'],
    ['clock','What time does the clock show?',{hours:8,minutes:30}, ['8:00','8:30','9:00','9:30'],'8:30'],
    ['clock','What time does the clock show?',{hours:10,minutes:30},['10:00','10:30','11:00','11:30'],'10:30'],
    ['clock','What time does the clock show?',{hours:11,minutes:30},['11:00','11:30','12:00','12:30'],'11:30'],
    // ── Quarter Hours ──
    ['clock','What time does the clock show?',{hours:1,minutes:15}, ['1:00','1:15','1:30','2:15'],'1:15'],
    ['clock','What time does the clock show?',{hours:2,minutes:15}, ['2:00','2:15','2:30','2:45'],'2:15'],
    ['clock','What time does the clock show?',{hours:4,minutes:15}, ['4:00','4:15','4:30','5:15'],'4:15'],
    ['clock','What time does the clock show?',{hours:7,minutes:15}, ['6:45','7:00','7:15','7:30'],'7:15'],
    ['clock','What time does the clock show?',{hours:10,minutes:15},['9:45','10:00','10:15','10:30'],'10:15'],
    ['clock','What time does the clock show?',{hours:2,minutes:45}, ['2:15','2:30','2:45','3:00'],'2:45'],
    ['clock','What time does the clock show?',{hours:3,minutes:45}, ['3:15','3:30','3:45','4:00'],'3:45'],
    ['clock','What time does the clock show?',{hours:4,minutes:30}, ['4:30','5:00','4:15','3:30'],'4:30'],
    ['clock','What time does the clock show?',{hours:6,minutes:45}, ['6:15','6:30','6:45','7:00'],'6:45'],
    ['clock','What time does the clock show?',{hours:8,minutes:45}, ['8:15','8:30','8:45','9:00'],'8:45'],
    ['clock','What time does the clock show?',{hours:5,minutes:45}, ['5:15','5:30','5:45','6:00'],'5:45'],
    // ── 5-Minute Intervals ──
    ['clock','What time does the clock show?',{hours:1,minutes:5},  ['1:00','1:05','1:10','1:15'],'1:05'],
    ['clock','What time does the clock show?',{hours:2,minutes:10}, ['2:00','2:05','2:10','2:15'],'2:10'],
    ['clock','What time does the clock show?',{hours:3,minutes:20}, ['3:15','3:20','3:25','3:30'],'3:20'],
    ['clock','What time does the clock show?',{hours:4,minutes:25}, ['4:20','4:25','4:30','4:35'],'4:25'],
    ['clock','What time does the clock show?',{hours:5,minutes:35}, ['5:30','5:35','5:40','5:45'],'5:35'],
    ['clock','What time does the clock show?',{hours:6,minutes:40}, ['6:35','6:40','6:45','6:50'],'6:40'],
    ['clock','What time does the clock show?',{hours:7,minutes:50}, ['7:45','7:50','7:55','8:00'],'7:50'],
    ['clock','What time does the clock show?',{hours:7,minutes:0},  ['7:30','7:00','6:30','8:00'],'7:00'],
    ['clock','What time does the clock show?',{hours:8,minutes:55}, ['8:50','8:55','9:00','9:05'],'8:55'],
    // ── Match the Time (clock_match) ──
    ['clock_match','Which clock shows 3:30?', {display_time:'3:30', clock_options:[{h:3,m:30},{h:3,m:0},{h:6,m:15},{h:4,m:30}]},['3:30','3:00','6:15','4:30'],'3:30'],
    ['clock_match','Which clock shows 9:15?', {display_time:'9:15', clock_options:[{h:9,m:0},{h:9,m:15},{h:9,m:30},{h:3,m:15}]},['9:00','9:15','9:30','3:15'],'9:15'],
    ['clock_match','Which clock shows 6:00?', {display_time:'6:00', clock_options:[{h:6,m:0},{h:6,m:30},{h:12,m:0},{h:3,m:0}]},['6:00','6:30','12:00','3:00'],'6:00'],
    ['clock_match','Which clock shows 1:45?', {display_time:'1:45', clock_options:[{h:1,m:15},{h:1,m:30},{h:1,m:45},{h:2,m:15}]},['1:15','1:30','1:45','2:15'],'1:45'],
    ['clock_match','Which clock shows 11:30?',{display_time:'11:30',clock_options:[{h:11,m:0},{h:11,m:30},{h:12,m:30},{h:10,m:30}]},['11:00','11:30','12:30','10:30'],'11:30'],
    ['clock_match','Which clock shows 4:20?', {display_time:'4:20', clock_options:[{h:4,m:10},{h:4,m:20},{h:4,m:25},{h:5,m:20}]},['4:10','4:20','4:25','5:20'],'4:20'],
    // ── AM / PM ──
    ['multiple_choice','You eat breakfast at 7:30. Is it AM or PM?',                   null,['AM','PM'],'AM'],
    ['multiple_choice','You go to bed at 9:00 at night. Is it AM or PM?',              null,['AM','PM'],'PM'],
    ['multiple_choice','School starts at 8:15 in the morning. Is it AM or PM?',        null,['AM','PM'],'AM'],
    ['multiple_choice','You eat dinner at 6:00 in the evening. Is it AM or PM?',       null,['AM','PM'],'PM'],
    ['multiple_choice','You wake up at 7:00 in the morning. Is it AM or PM?',          null,['AM','PM'],'AM'],
    ['multiple_choice','Soccer practice ends at 5:30 in the afternoon. Is it AM or PM?',null,['AM','PM'],'PM'],
    // ── Elapsed Time ──
    ['multiple_choice','School starts at 8:00 AM and lunch is at 12:00 PM. How many hours is that?',null,['2 hours','3 hours','4 hours','5 hours'],'4 hours'],
    ['multiple_choice','It is 2:00 PM. Soccer practice is in 2 hours. What time does it start?',   null,['3:00 PM','4:00 PM','5:00 PM','6:00 PM'],'4:00 PM'],
    ['multiple_choice','You start reading at 1:00 PM and stop at 1:30 PM. How long did you read?', null,['15 minutes','30 minutes','45 minutes','1 hour'],'30 minutes'],
    ['multiple_choice','The movie starts at 3:00 PM and is 2 hours long. What time does it end?',  null,['4:00 PM','5:00 PM','6:00 PM','7:00 PM'],'5:00 PM'],
    ['multiple_choice','It is 9:00 AM. Recess is in 1 hour and 30 minutes. What time is recess?',  null,['9:30 AM','10:00 AM','10:30 AM','11:00 AM'],'10:30 AM'],
    ['multiple_choice','Dinner starts at 6:00 PM and takes 30 minutes. What time does it end?',    null,['6:15 PM','6:30 PM','6:45 PM','7:00 PM'],'6:30 PM'],
    // ── Word Problems ──
    ["multiple_choice","Jenny's dance class starts at 4:00 PM and lasts 1 hour. What time does it end?",null,['4:30 PM','5:00 PM','5:30 PM','6:00 PM'],'5:00 PM'],
    ['multiple_choice','It is 10:00 AM. Lunch is in 2 hours. What time is lunch?',                null,['11:00 AM','12:00 PM','1:00 PM','2:00 PM'],'12:00 PM'],
    ['multiple_choice','Tom goes to the park at 3:30 PM and plays for 1 hour. What time does he go home?',null,['4:00 PM','4:30 PM','5:00 PM','5:30 PM'],'4:30 PM'],
    ['multiple_choice','A TV show starts at 7:00 PM and is 30 minutes long. What time does it end?',null,['7:15 PM','7:30 PM','7:45 PM','8:00 PM'],'7:30 PM'],
    ['multiple_choice','Math class starts at 9:00 AM and lasts 45 minutes. What time does it end?',null,['9:30 AM','9:45 AM','10:00 AM','10:15 AM'],'9:45 AM'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query(
      'INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['time', type, text, JSON.stringify(visual), JSON.stringify(options), answer]
    );
  }
  console.log(`✅ ${qs.length} time questions seeded`);
}

async function seedAllTopics() {
  const topics = [
    { name: 'skip_count', fn: seedSkipCounting },
    { name: 'place_value', fn: seedPlaceValue },
    { name: 'addition', fn: seedAddition },
    { name: 'subtraction', fn: seedSubtraction },
    { name: 'multiply', fn: seedMultiplication },
    { name: 'fractions', fn: seedFractions },
    { name: 'measurement', fn: seedMeasurement },
    { name: 'time_basics', fn: seedTimeBasics },
    { name: 'time_minutes', fn: seedTimeMinutes },
    { name: 'time_ampm', fn: seedTimeAMPM },
    { name: 'time_seasons', fn: seedTimeSeasons },
    { name: 'money', fn: seedMoney },
    { name: 'geometry', fn: seedGeometry },
    { name: 'graphing', fn: seedGraphing },
    { name: 'word_prob', fn: seedWordProblems },
  ];

  for (const { name, fn } of topics) {
    const count = await pool.query(`SELECT COUNT(*) FROM questions WHERE topic=$1`, [name]);
    if (parseInt(count.rows[0].count) === 0) await fn();
  }
}

async function seedSkipCounting() {
  const qs = [
    ['multiple_choice','Skip count by 2. What comes next? 2, 4, 6, ___',null,['7','8','9','10'],'8'],
    ['multiple_choice','Skip count by 5. What comes next? 5, 10, 15, ___',null,['20','25','30','35'],'20'],
    ['multiple_choice','Skip count by 10. What comes next? 10, 20, 30, ___',null,['35','40','50','55'],'40'],
    ['multiple_choice','Skip count by 3. What comes next? 3, 6, 9, ___',null,['10','11','12','13'],'12'],
    ['multiple_choice','Skip count by 2. What comes next? 8, 10, 12, ___',null,['13','14','15','16'],'14'],
    ['multiple_choice','Skip count by 5. What comes next? 20, 25, 30, ___',null,['32','33','34','35'],'35'],
    ['multiple_choice','Skip count by 10. What comes next? 40, 50, 60, ___',null,['65','70','80','85'],'70'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['skip_count', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Skip counting questions seeded');
}

async function seedPlaceValue() {
  const qs = [
    ['multiple_choice','What is 3 tens + 5 ones?',null,['35','53','305','350'],'35'],
    ['multiple_choice','In the number 47, the 4 is in the ___ place.',null,['ones','tens','hundreds','thousands'],'tens'],
    ['multiple_choice','In the number 82, the 2 is in the ___ place.',null,['ones','tens','hundreds','thousands'],'ones'],
    ['multiple_choice','How many tens are in 50?',null,['3','4','5','6'],'5'],
    ['multiple_choice','What is the same as 2 tens + 8 ones?',null,['28','82','208','280'],'28'],
    ['multiple_choice','In the number 64, what is the value of the 6?',null,['6','60','600','6000'],'60'],
    ['multiple_choice','Which number has 3 in the tens place?',null,['31','13','130','310'],'31'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['place_value', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Place value questions seeded');
}

async function seedAddition() {
  const qs = [
    ['multiple_choice','2 + 3 = ___',null,['4','5','6','7'],'5'],
    ['multiple_choice','4 + 5 = ___',null,['8','9','10','11'],'9'],
    ['multiple_choice','7 + 6 = ___',null,['11','12','13','14'],'13'],
    ['multiple_choice','12 + 8 = ___',null,['18','19','20','21'],'20'],
    ['multiple_choice','15 + 7 = ___',null,['21','22','23','24'],'22'],
    ['multiple_choice','23 + 14 = ___',null,['35','36','37','38'],'37'],
    ['multiple_choice','32 + 25 = ___',null,['56','57','58','59'],'57'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['addition', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Addition questions seeded');
}

async function seedSubtraction() {
  const qs = [
    ['multiple_choice','5 - 2 = ___',null,['2','3','4','5'],'3'],
    ['multiple_choice','9 - 4 = ___',null,['4','5','6','7'],'5'],
    ['multiple_choice','10 - 3 = ___',null,['6','7','8','9'],'7'],
    ['multiple_choice','15 - 6 = ___',null,['8','9','10','11'],'9'],
    ['multiple_choice','20 - 8 = ___',null,['11','12','13','14'],'12'],
    ['multiple_choice','28 - 12 = ___',null,['15','16','17','18'],'16'],
    ['multiple_choice','35 - 14 = ___',null,['19','20','21','22'],'21'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['subtraction', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Subtraction questions seeded');
}

async function seedMultiplication() {
  const qs = [
    // Times 2 (multiplier 2)
    ['multiple_choice','2 × 1 = ___',null,['1','2','3','4'],'2'],
    ['multiple_choice','2 × 2 = ___',null,['2','3','4','5'],'4'],
    ['multiple_choice','2 × 3 = ___',null,['5','6','7','8'],'6'],
    ['multiple_choice','2 × 4 = ___',null,['6','7','8','9'],'8'],
    ['multiple_choice','2 × 5 = ___',null,['8','9','10','11'],'10'],
    ['multiple_choice','2 × 6 = ___',null,['10','11','12','13'],'12'],
    ['multiple_choice','2 × 7 = ___',null,['12','13','14','15'],'14'],
    ['multiple_choice','2 × 8 = ___',null,['14','15','16','17'],'16'],
    // Times 3 (multiplier 3)
    ['multiple_choice','3 × 1 = ___',null,['1','2','3','4'],'3'],
    ['multiple_choice','3 × 2 = ___',null,['4','5','6','7'],'6'],
    ['multiple_choice','3 × 3 = ___',null,['8','9','10','11'],'9'],
    ['multiple_choice','3 × 4 = ___',null,['10','11','12','13'],'12'],
    ['multiple_choice','3 × 5 = ___',null,['12','13','14','15'],'15'],
    ['multiple_choice','3 × 6 = ___',null,['16','17','18','19'],'18'],
    ['multiple_choice','3 × 7 = ___',null,['18','19','20','21'],'21'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['multiply', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Multiplication questions seeded (×2 and ×3 only)');
}

async function seedFractions() {
  const qs = [
    ['multiple_choice','How many halves are in one whole?',null,['1','2','3','4'],'2'],
    ['multiple_choice','1/2 is ___ than 1/4.',null,['smaller','larger','equal to','less than'],'larger'],
    ['multiple_choice','Which is bigger: 1/3 or 1/2?',null,['1/3','1/2','equal','neither'],'1/2'],
    ['multiple_choice','How many quarters are in one whole?',null,['2','3','4','5'],'4'],
    ['multiple_choice','1/4 means ___ equal parts.',null,['2','3','4','5'],'4'],
    ['multiple_choice','Which fraction is smallest: 1/2, 1/3, 1/4?',null,['1/2','1/3','1/4','equal'],'1/4'],
    ['multiple_choice','If you eat 1/2 of a pizza, how much is left?',null,['1/2','1/3','1/4','0'],'1/2'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['fractions', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Fractions questions seeded');
}

async function seedMeasurement() {
  const qs = [
    ['multiple_choice','Which is longer: 1 foot or 1 inch?',null,['foot','inch','equal','unknown'],'foot'],
    ['multiple_choice','How many inches are in 1 foot?',null,['10','12','15','20'],'12'],
    ['multiple_choice','A ruler is usually ___ inches long.',null,['6','12','18','24'],'12'],
    ['multiple_choice','Which is heavier: 1 pound or 1 ounce?',null,['pound','ounce','equal','unknown'],'pound'],
    ['multiple_choice','How many centimeters are in 1 meter?',null,['50','75','100','200'],'100'],
    ['multiple_choice','A door is about 7 ___ tall.',null,['inches','feet','yards','miles'],'feet'],
    ['multiple_choice','This pencil is about ___ inches long.',null,['3','6','12','24'],'6'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['measurement', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Measurement questions seeded');
}

async function seedMoney() {
  const qs = [
    ['multiple_choice','How much is a penny worth?',null,['1¢','5¢','10¢','25¢'],'1¢'],
    ['multiple_choice','How much is a nickel worth?',null,['1¢','5¢','10¢','25¢'],'5¢'],
    ['multiple_choice','How much is a dime worth?',null,['1¢','5¢','10¢','25¢'],'10¢'],
    ['multiple_choice','How much is a quarter worth?',null,['1¢','5¢','10¢','25¢'],'25¢'],
    ['multiple_choice','2 dimes = ___ cents',null,['10','15','20','25'],'20'],
    ['multiple_choice','3 nickels = ___ cents',null,['10','15','20','25'],'15'],
    ['multiple_choice','How many pennies = 1 dime?',null,['5','10','15','20'],'10'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['money', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Money questions seeded');
}

// ── TIME TELLING SUBSECTIONS (focused on weak areas) ──

async function seedTimeBasics() {
  const qs = [
    ['clock','What time does the clock show?',{hours:1,minutes:0}, ['1:00','2:00','1:30','12:00'],'1:00'],
    ['clock','What time does the clock show?',{hours:5,minutes:0}, ['5:00','6:00','5:30','4:00'],'5:00'],
    ['clock','What time does the clock show?',{hours:8,minutes:0}, ['7:00','8:00','8:30','9:00'],'8:00'],
    ['clock','What time does the clock show?',{hours:10,minutes:0},['10:00','11:00','9:00','10:30'],'10:00'],
    ['clock','What time does the clock show?',{hours:11,minutes:0},['10:00','11:30','11:00','12:00'],'11:00'],
    ['clock','What time does the clock show?',{hours:6,minutes:0}, ['5:30','6:00','6:30','7:00'],'6:00'],
    ['clock','What time does the clock show?',{hours:3,minutes:0}, ['2:30','3:00','3:30','4:00'],'3:00'],
    ['clock','What time does the clock show?',{hours:1,minutes:30}, ['1:00','1:30','2:00','2:30'],'1:30'],
    ['clock','What time does the clock show?',{hours:3,minutes:30}, ['3:00','3:30','4:00','4:30'],'3:30'],
    ['clock','What time does the clock show?',{hours:5,minutes:30}, ['5:00','5:30','6:00','6:30'],'5:30'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['time_basics', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Time basics (whole/half hours) seeded');
}

async function seedTimeMinutes() {
  const qs = [
    ['clock','What time does the clock show?',{hours:1,minutes:15}, ['1:00','1:15','1:30','2:15'],'1:15'],
    ['clock','What time does the clock show?',{hours:2,minutes:15}, ['2:00','2:15','2:30','2:45'],'2:15'],
    ['clock','What time does the clock show?',{hours:4,minutes:15}, ['4:00','4:15','4:30','5:15'],'4:15'],
    ['clock','What time does the clock show?',{hours:7,minutes:15}, ['6:45','7:00','7:15','7:30'],'7:15'],
    ['clock','What time does the clock show?',{hours:1,minutes:5},  ['1:00','1:05','1:10','1:15'],'1:05'],
    ['clock','What time does the clock show?',{hours:2,minutes:10}, ['2:00','2:05','2:10','2:15'],'2:10'],
    ['clock','What time does the clock show?',{hours:3,minutes:20}, ['3:15','3:20','3:25','3:30'],'3:20'],
    ['clock','What time does the clock show?',{hours:4,minutes:25}, ['4:20','4:25','4:30','4:35'],'4:25'],
    ['clock','What time does the clock show?',{hours:5,minutes:35}, ['5:30','5:35','5:40','5:45'],'5:35'],
    ['clock','What time does the clock show?',{hours:6,minutes:40}, ['6:35','6:40','6:45','6:50'],'6:40'],
    ['clock','What time does the clock show?',{hours:7,minutes:50}, ['7:45','7:50','7:55','8:00'],'7:50'],
    ['clock','What time does the clock show?',{hours:8,minutes:55}, ['8:50','8:55','9:00','9:05'],'8:55'],
    ['clock','What time does the clock show?',{hours:2,minutes:45}, ['2:15','2:30','2:45','3:00'],'2:45'],
    ['clock','What time does the clock show?',{hours:3,minutes:45}, ['3:15','3:30','3:45','4:00'],'3:45'],
    ['clock','What time does the clock show?',{hours:4,minutes:30}, ['4:30','5:00','4:15','3:30'],'4:30'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['time_minutes', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Time minutes (5-min, 15-min, quarter hours) seeded');
}

async function seedTimeAMPM() {
  const qs = [
    ['multiple_choice','You eat breakfast at 7:30. Is it AM or PM?',                   null,['AM','PM'],'AM'],
    ['multiple_choice','You go to bed at 9:00 at night. Is it AM or PM?',              null,['AM','PM'],'PM'],
    ['multiple_choice','School starts at 8:15 in the morning. Is it AM or PM?',        null,['AM','PM'],'AM'],
    ['multiple_choice','You eat dinner at 6:00 in the evening. Is it AM or PM?',       null,['AM','PM'],'PM'],
    ['multiple_choice','You wake up at 7:00 in the morning. Is it AM or PM?',          null,['AM','PM'],'AM'],
    ['multiple_choice','Soccer practice ends at 5:30 in the afternoon. Is it AM or PM?',null,['AM','PM'],'PM'],
    ['multiple_choice','School starts at 8:00 AM and lunch is at 12:00 PM. How many hours is that?',null,['2 hours','3 hours','4 hours','5 hours'],'4 hours'],
    ['multiple_choice','It is 2:00 PM. Soccer practice is in 2 hours. What time does it start?',   null,['3:00 PM','4:00 PM','5:00 PM','6:00 PM'],'4:00 PM'],
    ['multiple_choice','You start reading at 1:00 PM and stop at 1:30 PM. How long did you read?', null,['15 minutes','30 minutes','45 minutes','1 hour'],'30 minutes'],
    ['multiple_choice','The movie starts at 3:00 PM and is 2 hours long. What time does it end?',  null,['4:00 PM','5:00 PM','6:00 PM','7:00 PM'],'5:00 PM'],
    ['multiple_choice','It is 9:00 AM. Recess is in 1 hour and 30 minutes. What time is recess?',  null,['9:30 AM','10:00 AM','10:30 AM','11:00 AM'],'10:30 AM'],
    ['multiple_choice','Dinner starts at 6:00 PM and takes 30 minutes. What time does it end?',    null,['6:15 PM','6:30 PM','6:45 PM','7:00 PM'],'6:30 PM'],
    ["multiple_choice","Jenny's dance class starts at 4:00 PM and lasts 1 hour. What time does it end?",null,['4:30 PM','5:00 PM','5:30 PM','6:00 PM'],'5:00 PM'],
    ['multiple_choice','It is 10:00 AM. Lunch is in 2 hours. What time is lunch?',                null,['11:00 AM','12:00 PM','1:00 PM','2:00 PM'],'12:00 PM'],
    ['multiple_choice','Tom goes to the park at 3:30 PM and plays for 1 hour. What time does he go home?',null,['4:00 PM','4:30 PM','5:00 PM','5:30 PM'],'4:30 PM'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['time_ampm', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Time AM/PM & elapsed time (15 questions) seeded');
}

async function seedTimeSeasons() {
  const qs = [
    ['multiple_choice','What season comes after winter?',null,['Spring','Summer','Fall','Winter'],'Spring'],
    ['multiple_choice','What season is it when leaves fall from trees?',null,['Spring','Summer','Fall','Winter'],'Fall'],
    ['multiple_choice','What season is the hottest?',null,['Spring','Summer','Fall','Winter'],'Summer'],
    ['multiple_choice','What season is the coldest?',null,['Spring','Summer','Fall','Winter'],'Winter'],
    ['multiple_choice','Which month is in summer?',null,['March','June','September','December'],'June'],
    ['multiple_choice','Which month is in winter?',null,['January','April','July','October'],'January'],
    ['multiple_choice','How many months are in each season?',null,['2','3','4','6'],'3'],
    ['multiple_choice','What month comes after January?',null,['December','February','March','April'],'February'],
    ['multiple_choice','What month comes after June?',null,['May','July','August','September'],'July'],
    ['multiple_choice','What month comes after September?',null,['August','October','November','December'],'October'],
    ['multiple_choice','January is in which season?',null,['Spring','Summer','Fall','Winter'],'Winter'],
    ['multiple_choice','July is in which season?',null,['Spring','Summer','Fall','Winter'],'Summer'],
    ['multiple_choice','October is in which season?',null,['Spring','Summer','Fall','Winter'],'Fall'],
    ['multiple_choice','April is in which season?',null,['Spring','Summer','Fall','Winter'],'Spring'],
    ['multiple_choice','How many months are in a year?',null,['10','11','12','13'],'12'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['time_seasons', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Time seasons & months (15 questions) seeded');
}

async function seedGeometry() {
  const qs = [
    ['multiple_choice','How many sides does a triangle have?',null,['2','3','4','5'],'3'],
    ['multiple_choice','How many sides does a square have?',null,['3','4','5','6'],'4'],
    ['multiple_choice','How many sides does a circle have?',null,['0','1','2','infinite'],'0'],
    ['multiple_choice','Which shape has 5 sides?',null,['square','pentagon','hexagon','triangle'],'pentagon'],
    ['multiple_choice','Which shape has 6 sides?',null,['pentagon','hexagon','octagon','triangle'],'hexagon'],
    ['multiple_choice','A ball is shaped like a ___.',null,['cube','circle','sphere','cone'],'sphere'],
    ['multiple_choice','Which has the most sides?',null,['triangle','square','pentagon','hexagon'],'hexagon'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['geometry', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Geometry questions seeded');
}

async function seedGraphing() {
  const qs = [
    ['multiple_choice','Which symbol shows we collected data? ◯ ☐ ✓',null,['◯','☐','✓','?'],'✓'],
    ['multiple_choice','In a bar graph, taller bars mean ___.',null,['more','less','equal','unknown'],'more'],
    ['multiple_choice','Apples ▢▢▢ Oranges ▢▢. How many apples?',null,['1','2','3','4'],'3'],
    ['multiple_choice','In a picture graph, each ◯ = 1. How many ◯◯◯?',null,['1','2','3','4'],'3'],
    ['multiple_choice','Which type shows data with pictures?',null,['bar graph','tally','picture graph','line graph'],'picture graph'],
    ['multiple_choice','A tally mark ✓ counts as ___.',null,['1','2','3','5'],'1'],
    ['multiple_choice','In a tally, five marks look like ✓✓✓✓⁄. This is ___ marks.',null,['4','5','6','10'],'5'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['graphing', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Graphing questions seeded');
}

async function seedWordProblems() {
  const qs = [
    ['multiple_choice','Sam has 3 apples. He gets 2 more. How many does he have?',null,['4','5','6','7'],'5'],
    ['multiple_choice','There are 8 birds on a tree. 3 fly away. How many are left?',null,['4','5','6','7'],'5'],
    ['multiple_choice','Maria has 5 stickers. She buys 4 more. How many total?',null,['8','9','10','11'],'9'],
    ['multiple_choice','There are 12 cookies. You eat 5. How many are left?',null,['6','7','8','9'],'7'],
    ['multiple_choice','John has 4 toy cars. His dad gives him 3 more. How many does he have now?',null,['5','6','7','8'],'7'],
    ['multiple_choice','There are 10 crayons in a box. 2 break. How many work?',null,['7','8','9','10'],'8'],
    ['multiple_choice','Sarah has 6 books. She gets 4 more. How many books does she have?',null,['8','9','10','11'],'10'],
  ];
  for (const [type, text, visual, options, answer] of qs) {
    await pool.query('INSERT INTO questions (topic, question_type, question_text, visual_data, options, correct_answer) VALUES ($1,$2,$3,$4,$5,$6)',
      ['word_prob', type, text, JSON.stringify(visual), JSON.stringify(options), answer]);
  }
  console.log('✅ Word problems questions seeded');
}

initStudentDB().catch(err => console.error('❌ Student DB init error:', err));

// ─── Student Routes ───────────────────────────────────────────────────────────

app.get('/api/student/list', async (_req, res) => {
  try {
    const r = await pool.query('SELECT id, name FROM students ORDER BY name');
    res.json(r.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/student/login', async (req, res) => {
  const { studentId, pin } = req.body;
  try {
    const r = await pool.query('SELECT id, name FROM students WHERE id=$1 AND pin=$2', [studentId, pin]);
    if (!r.rows.length) return res.status(401).json({ error: 'Wrong PIN. Try again!' });
    res.json(r.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/student/register', async (req, res) => {
  const { name, pin, teacherPassword } = req.body;
  if (teacherPassword !== (process.env.TEACHER_PASSWORD || 'teacher123'))
    return res.status(401).json({ error: 'Invalid teacher password' });
  try {
    const r = await pool.query('INSERT INTO students (name, pin) VALUES ($1,$2) RETURNING id, name', [name, pin]);
    res.json(r.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/teacher/student/:studentId', async (req, res) => {
  if (req.query.password !== (process.env.TEACHER_PASSWORD || 'teacher123'))
    return res.status(401).json({ error: 'Unauthorized' });
  const { studentId } = req.params;
  try {
    // Delete all session answers for this student
    await pool.query(
      'DELETE FROM session_answers WHERE session_id IN (SELECT id FROM sessions WHERE student_id=$1)',
      [studentId]
    );
    // Delete all sessions for this student
    await pool.query('DELETE FROM sessions WHERE student_id=$1', [studentId]);
    // Delete the student
    await pool.query('DELETE FROM students WHERE id=$1', [studentId]);
    res.json({ ok: true, message: 'Student deleted successfully' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/student/dashboard', async (req, res) => {
  const { studentId } = req.query;
  try {
    const st = await pool.query('SELECT name FROM students WHERE id=$1', [studentId]);
    const sessions = await pool.query(
      `SELECT DISTINCT ON (topic) topic, score, total_questions, completed
       FROM sessions WHERE student_id=$1 AND date=CURRENT_DATE
       ORDER BY topic, id DESC`, [studentId]
    );
    // Get all available topics from the database
    const allTopics = await pool.query('SELECT DISTINCT topic FROM questions ORDER BY topic');
    const topics = allTopics.rows.map(r => r.topic).map(topic => {
      const s = sessions.rows.find(row => row.topic === topic);
      const total = s?.total_questions || 5;
      const score = s?.score || 0;
      const completed = s?.completed || false;
      const stars = completed ? Math.round((score / total) * 5) : 0;
      return { topic, completed, score, total, stars };
    });
    res.json({ name: st.rows[0]?.name, topics });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/student/questions', async (req, res) => {
  const { studentId, topic } = req.query;
  try {
    const session = await pool.query(
      'INSERT INTO sessions (student_id, topic) VALUES ($1,$2) RETURNING id', [studentId, topic]
    );
    const questions = await pool.query(
      'SELECT id, question_text, question_type, visual_data, options, correct_answer FROM questions WHERE topic=$1 ORDER BY RANDOM() LIMIT 15', [topic]
    );
    res.json({ sessionId: session.rows[0].id, questions: questions.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/student/answer', async (req, res) => {
  const { sessionId, questionId, answerGiven, isCorrect, timeSpentSecs } = req.body;
  try {
    const q = await pool.query('SELECT correct_answer FROM questions WHERE id=$1', [questionId]);
    await pool.query(
      'INSERT INTO session_answers (session_id, question_id, answer_given, correct_answer, is_correct, time_spent_secs) VALUES ($1,$2,$3,$4,$5,$6)',
      [sessionId, questionId, answerGiven, q.rows[0].correct_answer, isCorrect, timeSpentSecs]
    );
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/student/session/complete', async (req, res) => {
  const { sessionId, score, total, timeSpentSecs } = req.body;
  try {
    await pool.query(
      'UPDATE sessions SET score=$1, total_questions=$2, time_spent_secs=$3, ended_at=NOW(), completed=TRUE WHERE id=$4',
      [score, total, timeSpentSecs, sessionId]
    );
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── Teacher Routes ───────────────────────────────────────────────────────────

const TEACHER_PASS = process.env.TEACHER_PASSWORD || 'teacher123';

app.post('/api/teacher/login', (req, res) => {
  if (req.body.password !== TEACHER_PASS) return res.status(401).json({ error: 'Wrong password' });
  res.json({ ok: true });
});

app.get('/api/teacher/progress', async (req, res) => {
  if (req.query.password !== TEACHER_PASS) return res.status(401).json({ error: 'Unauthorized' });
  const date = req.query.date || new Date().toISOString().split('T')[0];
  try {
    const students = await pool.query('SELECT id, name FROM students ORDER BY name');
    const sessions = await pool.query(
      `SELECT DISTINCT ON (student_id, topic) student_id, topic, score, total_questions, time_spent_secs, completed
       FROM sessions WHERE date=$1 ORDER BY student_id, topic, id DESC`, [date]
    );
    const result = students.rows.map(student => {
      const ss = sessions.rows.filter(s => s.student_id === student.id);
      const topics = ['time','calendar','money'].map(topic => {
        const s = ss.find(r => r.topic === topic);
        return { topic, score: s?.score||0, total: s?.total_questions||0,
          completed: s?.completed||false, timeSpent: s?.time_spent_secs||0 };
      });
      return { id: student.id, name: student.name, topics,
        totalScore: topics.reduce((a,t)=>a+t.score,0),
        totalQuestions: topics.reduce((a,t)=>a+t.total,0),
        totalTime: topics.reduce((a,t)=>a+t.timeSpent,0),
        allCompleted: topics.every(t=>t.completed) };
    });
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/teacher/student-detail', async (req, res) => {
  if (req.query.password !== TEACHER_PASS) return res.status(401).json({ error: 'Unauthorized' });
  const { studentId, date } = req.query;
  const d = date || new Date().toISOString().split('T')[0];
  try {
    const student = await pool.query('SELECT name FROM students WHERE id=$1', [studentId]);
    const sessions = await pool.query(
      `SELECT DISTINCT ON (topic) id, topic, score, total_questions, time_spent_secs, completed, started_at
       FROM sessions WHERE student_id=$1 AND date=$2 ORDER BY topic, id DESC`, [studentId, d]
    );
    const sessionsWithAnswers = await Promise.all(sessions.rows.map(async session => {
      const answers = await pool.query(
        `SELECT sa.answer_given, sa.correct_answer, sa.is_correct, sa.time_spent_secs,
                q.question_text, q.question_type, q.visual_data, q.options
         FROM session_answers sa JOIN questions q ON q.id=sa.question_id
         WHERE sa.session_id=$1 ORDER BY sa.answered_at`, [session.id]
      );
      return { ...session, answers: answers.rows };
    }));
    res.json({ name: student.rows[0]?.name, sessions: sessionsWithAnswers });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

