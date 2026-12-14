import { createGame, collectFlag, crash, deploySmoke, tickFuel } from './game.js';
import { directionForKey, moveOneTile } from './drive.js';

const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
const radar = document.querySelector('#radar');
const rctx = radar.getContext('2d');
const TILE = 32, COLS = 26, ROWS = 18;

const challengeRound = round => round >= 3 && (round - 3) % 4 === 0;
const id = (x,y) => `${x},${y}`;

function makeMaze() {
  const grid = Array.from({length: ROWS}, (_,y) => Array.from({length: COLS}, (_,x) => x===0||y===0||x===COLS-1||y===ROWS-1 ? '#' : '.'));
  for (const y of [4,8,13]) for (let x=2; x<COLS-2; x++) if (x%5!==2) grid[y][x]='#';
  for (const x of [5,11,17,22]) for (let y=2; y<ROWS-2; y++) if (y%5!==2) grid[y][x]='#';
  for (const [x,y] of [[3,3],[8,6],[14,3],[20,6],[3,11],[9,15],[15,11],[22,15],[7,10],[18,2]]) grid[y][x]='R';
  return grid;
}
const maze = makeMaze();
const traversable = (x,y) => maze[y]?.[x] === '.';
function openCells() {
  const cells=[];
  for(let y=1;y<ROWS-1;y++) for(let x=1;x<COLS-1;x++) if(traversable(x,y)&&maze[y][x]!== 'R') cells.push({x,y});
  return cells;
}
const cells = openCells();
function pickRoundContent(round) {
  const preferred = [{x:2,y:2},{x:8,y:2},{x:13,y:2},{x:19,y:2},{x:23,y:3},{x:3,y:7},{x:9,y:7},{x:15,y:7},{x:21,y:10},{x:23,y:15}];
  let flags=preferred.filter(p=>traversable(p.x,p.y));
  for(const p of cells) if(flags.length<10&&!flags.some(f=>f.x===p.x&&f.y===p.y)&&!(p.x===1&&p.y===1)) flags.push(p);
  flags=flags.slice(0,10).map((p,i)=>({...p,special:i===((round*3)%10),collected:false}));
  const spawns=[{x:24,y:1},{x:24,y:16},{x:1,y:16},{x:13,y:16}].filter(p=>traversable(p.x,p.y));
  return {flags, enemies:spawns.map(p=>({...p,stunned:0}))};
}
let state=createGame(), roundContent=pickRoundContent(1), player={x:1,y:1,dx:1,dy:0}, currentDirection=null, smokeTimer=0, moveTimer=0, enemyTimer=0, lastTime=0, gameStarted=false, audioEnabled=false;
const smokePuffs=[];
const audioCtx = window.AudioContext ? new AudioContext() : null;
function chirp(freq=540,duration=.055,type='square',gain=.035){ if(!audioEnabled||!audioCtx)return; const osc=audioCtx.createOscillator(), vol=audioCtx.createGain(); osc.type=type; osc.frequency.value=freq; vol.gain.setValueAtTime(gain,audioCtx.currentTime); vol.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+duration); osc.connect(vol).connect(audioCtx.destination);osc.start();osc.stop(audioCtx.currentTime+duration); }
function updateHud(){
 document.querySelector('#score').textContent=String(state.score).padStart(6,'0');document.querySelector('#round').textContent=String(state.round).padStart(2,'0');document.querySelector('#flags').textContent=String(state.flagsRemaining).padStart(2,'0');document.querySelector('#lives').textContent='♥ '.repeat(state.lives).trim()||'—';document.querySelector('#fuel').textContent=String(Math.ceil(state.fuel)).padStart(2,'0');document.querySelector('#fuel-bar').style.width=`${Math.max(0,state.fuel/60*100)}%`;
 document.querySelector('#round-note').textContent=challengeRound(state.round)?'CHALLENGE ROUND · FUEL IS YOUR HEAD START':`${state.flagsRemaining} FLAGS TO CLEAR`;
}
function resetBoard(round=state.round){ roundContent=pickRoundContent(round);player={x:1,y:1,dx:1,dy:0};currentDirection=null;smokePuffs.length=0;smokeTimer=0;moveTimer=0;enemyTimer=0; }
function begin(){
 if(state.status==='gameover'){state=createGame(1);resetBoard(1)}
 else if(state.status==='round-clear'){const score=state.score,lives=state.lives,next=state.round+1;state=createGame(next);state.score=score;state.lives=lives;resetBoard(next)}
 state.status='playing';gameStarted=true;document.querySelector('#overlay').classList.add('hidden');audioCtx?.resume();chirp(720,.08);updateHud();
}
document.querySelector('#start').addEventListener('click',begin);
document.addEventListener('keydown',e=>{ if(e.code==='Space'){e.preventDefault(); if(state.status==='playing') useSmoke();return;} if(e.key==='Enter'&&state.status!=='playing'){begin();return;}const dir=directionForKey(e.key);if(dir){e.preventDefault();currentDirection=dir;if(state.status==='playing'){player.dx=dir.x;player.dy=dir.y}}});
document.querySelector('#sound-toggle').addEventListener('click',e=>{audioEnabled=!audioEnabled;e.currentTarget.textContent=audioEnabled?'SOUND ON':'SOUND OFF';e.currentTarget.setAttribute('aria-pressed',String(audioEnabled));audioCtx?.resume();if(audioEnabled)chirp()});
function useSmoke(){if(state.fuel<3)return;state=deploySmoke(state);smokeTimer=2.2;for(const enemy of roundContent.enemies)enemy.stunned=2.2;smokePuffs.push({x:player.x,y:player.y,life:.7});chirp(180,.2,'sawtooth',.05);updateHud()}
function movePlayer(){ if(!currentDirection)return;const next=moveOneTile(player,currentDirection,traversable);if(next!==player)player={...player,...next,dx:currentDirection.x,dy:currentDirection.y}; }
function pathStep(enemy){
 const queue=[[enemy.x,enemy.y]], prev=new Map([[id(enemy.x,enemy.y),null]]);let target=null;
 while(queue.length){const [x,y]=queue.shift();if(x===player.x&&y===player.y){target=[x,y];break;}for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){const nx=x+dx,ny=y+dy,k=id(nx,ny);if(traversable(nx,ny)&&!prev.has(k)){prev.set(k,[x,y]);queue.push([nx,ny]);}}}
 if(!target)return;let k=id(...target),step=target;while(prev.get(k)&&id(...prev.get(k))!==id(enemy.x,enemy.y)){step=prev.get(k);k=id(...step)}if(prev.get(k))return step;
}
function hitCheck(){if(roundContent.enemies.some(e=>e.x===player.x&&e.y===player.y)){state=crash(state);resetBoard();chirp(100,.3,'sawtooth',.07);if(state.status==='gameover')showOverlay('RUN OVER','GAME OVER','The red cars caught up. Ready for another run?','PLAY AGAIN');else showOverlay('CAR LOST','CRASH!','A life is gone. Your flag-value run starts over.','CONTINUE');return true;}return false}
function stepGame(dt){
 state=tickFuel(state,dt*1000);smokeTimer=Math.max(0,smokeTimer-dt);for(const puff of smokePuffs)puff.life-=dt;while(smokePuffs.length&&smokePuffs[0].life<=0)smokePuffs.shift();
 moveTimer+=dt;const speed=state.fuel<=0?0.34:0.13;if(moveTimer>=speed){moveTimer=0;movePlayer();const flag=roundContent.flags.find(f=>!f.collected&&f.x===player.x&&f.y===player.y);if(flag){flag.collected=true;state=collectFlag(state,flag.special);chirp(flag.special?960:660,.07);if(state.status==='round-clear'){state.score+=Math.floor(state.fuel)*100;showOverlay('ROUND CLEAR',`ROUND ${String(state.round).padStart(2,'0')} CLEAR`,'Fuel remaining converts to bonus points.','NEXT ROUND');}updateHud()}if(hitCheck())return;}
 const challenge=challengeRound(state.round), enemiesAwake=!challenge||state.fuel<=0;enemyTimer+=dt;for(const enemy of roundContent.enemies)enemy.stunned=Math.max(0,enemy.stunned-dt);
 if(enemiesAwake&&enemyTimer>.46){enemyTimer=0;for(const enemy of roundContent.enemies){if(enemy.stunned<=0){const next=pathStep(enemy);if(next){enemy.x=next[0];enemy.y=next[1]}}}if(hitCheck())return;}
 updateHud();
}
function drawCar(x,y,color,dx=1,dy=0,glow=false){const cx=x*TILE+16,cy=y*TILE+16;ctx.save();ctx.translate(cx,cy);ctx.rotate(Math.atan2(dy,dx));ctx.shadowBlur=glow?15:0;ctx.shadowColor=color;ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(-11,-7,22,14,5);ctx.fill();ctx.fillStyle='#17201d';ctx.fillRect(-2,-5,8,10);ctx.fillStyle='#e8eee0';ctx.fillRect(7,-2,3,4);ctx.restore();}
function draw(){
 ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#0c1715';ctx.fillRect(0,0,canvas.width,canvas.height);
 for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){const tile=maze[y][x],px=x*TILE,py=y*TILE;if(tile==='#'){ctx.fillStyle='#27332e';ctx.fillRect(px,py,TILE,TILE);ctx.fillStyle='#33413a';ctx.fillRect(px+1,py+1,TILE-2,3);ctx.strokeStyle='#1b2421';ctx.strokeRect(px+.5,py+.5,TILE-1,TILE-1);}else{ctx.fillStyle=(x+y)%2?'#0e1b18':'#10201c';ctx.fillRect(px,py,TILE,TILE);ctx.fillStyle='#182b24';ctx.fillRect(px+13,py+15,2,2);if(tile==='R'){ctx.fillStyle='#737b67';ctx.beginPath();ctx.moveTo(px+7,py+24);ctx.lineTo(px+11,py+8);ctx.lineTo(px+24,py+9);ctx.lineTo(px+28,py+24);ctx.closePath();ctx.fill();ctx.fillStyle='#a2a98a';ctx.fillRect(px+13,py+10,8,2);}}}
 for(const flag of roundContent.flags)if(!flag.collected){const x=flag.x*TILE+16,y=flag.y*TILE+16;ctx.fillStyle=flag.special?'#fff3a1':'#f5d45b';ctx.shadowColor=flag.special?'#ffef84':'#efc741';ctx.shadowBlur=flag.special?17:8;ctx.fillRect(x-1,y-12,2,23);ctx.beginPath();ctx.moveTo(x+1,y-11);ctx.lineTo(x+12,y-7);ctx.lineTo(x+1,y-2);ctx.fill();ctx.shadowBlur=0;if(flag.special){ctx.fillStyle='#3c3320';ctx.font='bold 6px monospace';ctx.fillText('2×',x+2,y-5)}}
 for(const puff of smokePuffs){ctx.globalAlpha=Math.max(0,puff.life);ctx.fillStyle='#d6e0d1';ctx.shadowColor='#e6f0dd';ctx.shadowBlur=14;ctx.beginPath();ctx.arc(puff.x*TILE+16,puff.y*TILE+16,17*(1.5-puff.life),0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;ctx.shadowBlur=0}
 for(const enemy of roundContent.enemies){if(enemy.stunned>0){ctx.strokeStyle='#eaf1df';ctx.beginPath();ctx.arc(enemy.x*TILE+16,enemy.y*TILE+16,13,0,Math.PI*2);ctx.stroke()}drawCar(enemy.x,enemy.y,'#ff7058',-1,0)}drawCar(player.x,player.y,'#d9f848',player.dx,player.dy,true);
 rctx.clearRect(0,0,radar.width,radar.height);rctx.fillStyle='#0d1614';rctx.fillRect(0,0,radar.width,radar.height);const sx=radar.width/COLS,sy=radar.height/ROWS;for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++)if(maze[y][x]==='#'){rctx.fillStyle='#324038';rctx.fillRect(x*sx,y*sy,sx,sy)}for(const f of roundContent.flags)if(!f.collected){rctx.fillStyle=f.special?'#fff0a0':'#f4d25a';rctx.fillRect(f.x*sx-1,f.y*sy-1,3,3)}for(const e of roundContent.enemies){rctx.fillStyle='#ff7058';rctx.beginPath();rctx.arc((e.x+.5)*sx,(e.y+.5)*sy,3,0,7);rctx.fill()}rctx.fillStyle='#d9f848';rctx.beginPath();rctx.arc((player.x+.5)*sx,(player.y+.5)*sy,4,0,7);rctx.fill();
}
function showOverlay(kicker,title,copy,button){document.querySelector('#overlay-kicker').textContent=kicker;document.querySelector('#overlay-title').textContent=title;document.querySelector('#overlay-copy').textContent=copy;document.querySelector('#start').innerHTML=`${button} <span>↗</span>`;document.querySelector('#overlay').classList.remove('hidden')}
function frame(now){const dt=Math.min(.06,(now-lastTime)/1000||0);lastTime=now;if(gameStarted&&state.status==='playing')stepGame(dt);draw();requestAnimationFrame(frame)}
updateHud();requestAnimationFrame(frame);
