// Rules check in Node: reading quiz files, scoring, teams, jokers, the flow, and that the public view never holds
// the right answer before it's revealed. Run: node tools/check.js
const vm = require('vm'), fs = require('fs'), path = require('path');
const ctx = vm.createContext({ crypto, console, structuredClone, URL });
for (const f of ['core', 'quiz', 'packs']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx, { filename: f });
const G = s => vm.runInContext(s, ctx);
let fails = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) fails++; };

// Files
const csv = G('readQuiz(TEMPLATE_CSV, "pub_quiz.csv")');
check('template CSV reads: 2 rounds, 5 questions, no problems', csv.quiz.rounds.length === 2 && csv.quiz.rounds.reduce((n, r) => n + r.questions.length, 0) === 5 && !csv.problems.length);
check('CSV types: choice, tf, text, number', csv.quiz.rounds[0].questions.map(q => q.type).join() === 'choice,tf,text,number');
check('title from the file name', csv.quiz.title === 'pub quiz');
const semi = G(`readQuiz('question;answer;wrong1\\n"Capital of Peru; hmm";Lima;Cusco\\nSun is a star;true;', 'x.csv')`);
check('semicolon CSV with quotes', semi.quiz?.rounds[0].questions[0].q === 'Capital of Peru; hmm' && semi.quiz.rounds[0].questions[1].type === 'tf');
const plain = G(`readQuiz('Capital of France?,Paris,Lyon,Nice\\nTallest animal?,Giraffe,Elephant,Camel')`);
check('CSV without a header row', plain.quiz?.rounds[0].questions.length === 2 && plain.quiz.rounds[0].questions[0].answer === 'Paris');
const lines = G('readQuiz(SAMPLE_QUIZ)');
check('sample quiz: 4 rounds of 8, no problems', lines.quiz.rounds.length === 4 && lines.quiz.rounds.every(r => r.questions.length === 8) && !lines.problems.length);
check('alternates with ; become |', lines.quiz.rounds[0].questions[5].answer === 'Vatican City|Vatican|Holy See');
const bad = G(`readQuiz('# R\\nNo answer here |\\nGood one? | Yes | No\\nIs it? | maybe\\nHow many? | ~abc')`);
check('bad lines are reported, good ones kept', bad.quiz.rounds[0].questions.length === 3 && bad.problems.length === 1);
const json = G('readQuiz(quizToJSON(readQuiz(SAMPLE_QUIZ).quiz))');
check('JSON export reads back the same', JSON.stringify(json.quiz.rounds) === JSON.stringify(lines.quiz.rounds));
const back = G('readQuiz(quizToCSV(readQuiz(SAMPLE_QUIZ).quiz), "a.csv")');
check('CSV export reads back the same', JSON.stringify(back.quiz.rounds) === JSON.stringify(lines.quiz.rounds));
check('broken JSON says so', G('readQuiz("{oops")').problems[0].includes('JSON'));
check('only https pictures', G('normQuestion({q:"x",answer:"y",image:"javascript:alert(1)"}).q.image') === '' && G('normQuestion({q:"x",answer:"y",image:"https://a.b/c.png"}).q.image') === 'https://a.b/c.png');
check('sponsor links must be https', G('normSponsor({name:"A",link:"http://x.com",image:"data:image/png;base64,xx"})').link === '' && G('normSponsor({name:"A",link:"http://x.com",image:"data:image/png;base64,xx"})').image === '');
check('typed answers: forgiving', G('sameAnswer("leonardo davinci", "Leonardo da Vinci|da Vinci") && sameAnswer("the beatles", "Beatles") && !sameAnswer("1996","1995")'));

// A game
G(`var quiz = readQuiz(SAMPLE_QUIZ).quiz; var g = newGame(quiz, { teams: 2, speed: true, jokers: true }); var t = 1000;`);
G(`join(g, 'a', 'Ann'); join(g, 'b', 'Bob'); join(g, 'c', 'Ann'); join(g, 'd', 'shit head')`);
check('duplicate names get a number', G('g.players.c.name') === 'Ann 2');
check('names are filtered', G('g.players.d.name').startsWith('****'));
check('teams are balanced on join', G('Object.values(g.players).filter(p => p.team === 0).length') === 2);
check('players can pick a team', G('setTeam(g, "a", 1)') && G('g.players.a.team') === 1);
check('start needs the lobby', G('start(g)') && !G('start(g)'));
check('joker only in the intro of that round', G('playJoker(g, "a", 0)') && !G('playJoker(g, "a", 0)') && !G('playJoker(g, "b", 1)'));
G('next(g, t)');
const v1 = G('publicView(g, t)');
check('question phase: no answer in the view', v1.phase === 'question' && v1.q.answer === undefined && !JSON.stringify(v1).includes('"correct"') && v1.right === undefined);
G('var lay = g.layout[0][0]');
check('a right answer counts once', G('answer(g, "a", "0.0", lay.correct, t + 1000)') && !G('answer(g, "a", "0.0", lay.correct, t + 1000)'));
check('wrong key is refused', !G('answer(g, "b", "0.1", 0, t + 1000)'));
check('impossible option refused', !G('answer(g, "b", "0.0", 9, t + 1000)'));
G('answer(g, "b", "0.0", (lay.correct + 1) % lay.options.length, t + 2000); answer(g, "c", "0.0", lay.correct, t + 19000)');
check('not revealed until all answer or time runs out', !G('tick(g, t + 5000)'));
G('answer(g, "d", "0.0", lay.correct, t + 20500)');
check('reveal when everyone is in', G('tick(g, t + 20500)') && G('g.phase') === 'reveal');
const v2 = G('publicView(g, t)');
check('speed bonus: faster scores more, joker doubles', v2.pts.a === 2 * Math.round(100 * (1 - 0.5 * 1000 / 20000)) && v2.pts.c < 100 && v2.pts.b === 0);
check('answer shown at reveal, with counts', v2.q.answer === G('lay.correct') && v2.counts.reduce((a, b) => a + b, 0) === 4);
// Through the round to a text question (index 4) and a number question (index 7)
for (let i = 1; i < 8; i++) {
  G('next(g, t)');
  const q = G('curQ(g)');
  if (q.type === 'text' && /Barrier/.test(q.q)) { G('answer(g, "a", curKey(g), "great barier reef aus", t+100); answer(g, "b", curKey(g), "Australia", t+100); answer(g, "c", curKey(g), "Austrailia", t+100)'); }
  else if (q.type === 'number') { G('answer(g, "a", curKey(g), "10", t+100); answer(g, "b", curKey(g), "14", t+100); answer(g, "c", curKey(g), "11", t+100); answer(g, "d", curKey(g), "11", t+100)'); }
  G('reveal(g, t + 30000)');
  const v = G('publicView(g, t)');
  if (q.type === 'text' && /Barrier/.test(q.q)) {
    check('typed: right spelling and a small typo count', v.right.b && v.right.c && !v.right.a);
    check('host can accept another answer', G('accept(g, "great barier reef aus")') && G('publicView(g,t)').right.a);
    check('guesses listed without names', v.guesses.length === 3 && !JSON.stringify(v.guesses).includes('Ann'));
  }
  if (q.type === 'number') check('closest number: both 11s win, 10 and 14 not (answer 12)', v.right.c && v.right.d && !v.right.a && !v.right.b);
}
G('next(g, t)');
check('round end after the last question', G('g.phase') === 'roundEnd');
const tot = G('tally(g)');
check('round score equals total so far (no adjustments)', Object.keys(tot.total).every(id => tot.total[id] === tot.round[0][id]));
G('adjust(g, "b", 50)');
check('host adjustment counts in the total', G('tally(g)').total.b === tot.total.b + 50);
const teams = G('teamTally(g, tally(g).total)');
check('team sum', teams[1].score === G('tally(g).total.a + tally(g).total.b + tally(g).total.d'));
G('applySettings(g, { teamScore: "avg" })');
check('team average', G('teamTally(g, tally(g).total)')[1].score === Math.round(G('(tally(g).total.a + tally(g).total.b + tally(g).total.d) / 3')));
check('ties share a place', G('ranked([{name:"x",score:5},{name:"y",score:5},{name:"z",score:1}]).map(r=>r.place).join()') === '1,1,3');
// Skip, pause, kick, then play to the end
G('next(g, t)'); check('next round intro', G('g.phase') === 'intro' && G('g.r') === 1);
G('next(g, t)'); G('pause(g, t + 2000)'); check('pause holds the timer', !G('tick(g, t + 999999)') && G('g.left') === 18000);
G('pause(g, t + 50000)'); check('resume', G('g.deadline') === 69000);
G('skip(g, t + 50000)'); check('skip moves on with no points', G('g.qi') === 1 && G('g.phase') === 'question');
G('kick(g, "d")'); check('kicked player is gone and cannot rejoin', !G('g.players.d') && G('join(g, "d", "x")') !== null);
check('rejoin keeps the player', G('(g.players.a.on = false, join(g, "a", "Ann"), g.players.a.on && g.players.a.name === "Ann")'));
let guard = 0;
while (G('g.phase') !== 'final' && guard++ < 200) { if (G('g.phase') === 'question') G('reveal(g, t)'); else G('next(g, t)'); }
check('plays to the final', G('g.phase') === 'final');
check('results text has every player', ['Ann', 'Bob', 'Ann 2'].every(n => G('resultsText(g)').includes(n)));
check('results CSV has a column per round', G('resultsCSV(g)').split('\n')[0].split(',').length === 2 + 1 + 4 + 1);
G('playAgain(g)'); check('play again keeps players, clears scores', G('g.phase') === 'lobby' && Object.values(G('tally(g)').total).every(x => x === 0) && G('Object.keys(g.players).length') === 3);
// Auto mode
G('var g2 = newGame(quiz, { auto: true, autoGap: 5 }); join(g2, "x", "X"); start(g2); next(g2, 0); answer(g2, "x", "0.0", 0, 100); tick(g2, 200)');
check('auto: moves on by itself after the gap', G('g2.phase') === 'reveal' && !G('tick(g2, 4000)') && G('tick(g2, 5300)') && G('g2.phase') === 'question');
// A big room fits in one message
G('var g3 = newGame(quiz, { teams: 4, sponsors: Array.from({length: 10}, (_, i) => ({ name: "Sponsor " + i, text: "x".repeat(200), image: "https://example.com/" + i + ".png", link: "https://example.com" })) }); for (let i = 0; i < 80; i++) join(g3, "p" + i, "Player " + i); start(g3); next(g3, 0)');
check('80 players and 10 sponsors fit well under 256 KB', JSON.stringify(G('publicView(g3, 0)')).length < 60000);

console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
