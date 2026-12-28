(() => {
  'use strict';

  const STORE_KEY = 'speedcubing-flavio-v1';
  const HOLD_MS = 550;
  const $ = id => document.getElementById(id);
  const el = {
    padLeft: $('padLeft'), padRight: $('padRight'), display: $('timerDisplay'),
    status: $('timerStatus'), hint: $('timerHint'), dot: $('statusDot'),
    center: document.querySelector('.timer-center'), modeLabel: $('timerModeLabel'),
    studentSelect: $('studentSelect'), addStudent: $('addStudentBtn'), renameStudent: $('renameStudentBtn'),
    theme: $('themeBtn'), sound: $('soundBtn'), fullscreen: $('fullscreenBtn'),
    inspection: $('inspectionBtn'), inspectionLabel: $('inspectionLabel'),
    scrambleLength: $('scrambleLength'), scrambleText: $('scrambleText'),
    newScramble: $('newScrambleBtn'), copyScramble: $('copyScrambleBtn'), autoScramble: $('autoScramble'),
    count: $('statCount'), mean: $('statMean'), best: $('statBest'), last5: $('statLast5'), subStats: $('subStats'),
    resultsBody: $('resultsBody'), historyCaption: $('historyCaption'), clearResults: $('clearResultsBtn'),
    exportCsv: $('exportCsvBtn'), exportBackup: $('exportBackupBtn'), importBackup: $('importBackupBtn'), importFile: $('importFile'),
    info: $('infoDialog'), infoButton: $('infoBtn'), studentDialog: $('studentDialog'), studentForm: $('studentForm'),
    studentName: $('studentName'), studentDialogTitle: $('studentDialogTitle'), toast: $('toast')
  };

  const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const defaultData = () => ({
    version: 1,
    students: [{id: 'allenamento', name: 'Allenamento libero'}],
    selectedStudentId: 'allenamento',
    attempts: [],
    settings: {dark: true, sound: true, scrambleLength: 25, autoScramble: true}
  });

  function loadData() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (!raw || !Array.isArray(raw.students) || !Array.isArray(raw.attempts) || !raw.students.length) return defaultData();
      const base = defaultData();
      const students = raw.students.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string' && s.name.trim()).slice(0,1000);
      if (!students.length) return base;
      const validIds = new Set(students.map(s => s.id));
      return {
        version: 1,
        students,
        selectedStudentId: validIds.has(raw.selectedStudentId) ? raw.selectedStudentId : students[0].id,
        attempts: raw.attempts.filter(a => a && validIds.has(a.studentId) && Number.isFinite(a.elapsedMs) && a.elapsedMs >= 0 && ['none','plus2','dnf'].includes(a.penalty) && typeof a.id === 'string').slice(-20000),
        settings: {
          dark: raw.settings?.dark !== false,
          sound: raw.settings?.sound !== false,
          scrambleLength: raw.settings?.scrambleLength === 20 ? 20 : 25,
          autoScramble: raw.settings?.autoScramble !== false
        }
      };
    } catch (error) { console.warn('Ripristino dati non disponibile:',error); return defaultData(); }
  }
  let data = loadData();
  let phase = 'idle'; // idle -> holding -> armed -> running -> finished -> idle
  const touches = {left: new Set(), right: new Set()};
  const keysDown = {left: false, right: false};
  let armingTimer = null;
  let startAt = 0;
  let stoppedMs = 0;
  let currentScramble = '';
  let inspectionStartedAt = null;
  let pendingPenalty = 'none';
  let hasClearedSensors = true;
  let inspectionBeeps = {eight: false, twelve: false, fifteen: false, seventeen: false};
  let frameHandle = null;
  let wakeLock = null;
  let audioContext = null;
  let toastTimer = null;
  let editingStudent = false;

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); }
    catch (error) { console.warn('Salvataggio non riuscito:',error); toast('Memoria del dispositivo piena: esporta i risultati.'); }
  }
  function down(side) { return touches[side].size > 0 || keysDown[side]; }
  function bothDown() { return down('left') && down('right'); }
  function bothUp() { return !down('left') && !down('right'); }
  function selectAttempts() { return data.attempts.filter(a => a.studentId === data.selectedStudentId); }
  function visibleCentiseconds(ms) { return Math.floor(Math.max(ms,0)/10); }
  function formatCentiseconds(centis) {
    if (!Number.isFinite(centis)) return 'DNF';
    const cs = Math.max(0, Math.round(centis));
    const seconds = Math.floor(cs / 100);
    const frac = String(cs % 100).padStart(2,'0');
    if (seconds >= 60) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2,'0')}.${frac}`;
    return `${seconds}.${frac}`;
  }
  function formatMs(ms) { return formatCentiseconds(visibleCentiseconds(ms)); }
  function attemptCs(a) { return a.penalty === 'dnf' ? Infinity : visibleCentiseconds(a.elapsedMs) + (a.penalty === 'plus2' ? 200 : 0); }
  function formatAttempt(a) { return a.penalty === 'dnf' ? 'DNF' : formatCentiseconds(attemptCs(a)); }
  function averageCentis(values) { return values.length ? Math.round(values.reduce((sum,n) => sum + n, 0) / values.length) : NaN; }
  function lastAverage(attempts, number) {
    if (attempts.length < number) return '—';
    const values = attempts.slice(-number).map(attemptCs);
    return values.some(v => !Number.isFinite(v)) ? 'DNF' : formatCentiseconds(averageCentis(values));
  }
  function averageOfFive(attempts) {
    if (attempts.length < 5) return '—';
    const sorted = attempts.slice(-5).map(attemptCs).sort((a,b) => a-b).slice(1,4);
    return sorted.some(v => !Number.isFinite(v)) ? 'DNF' : formatCentiseconds(averageCentis(sorted));
  }
  function renderStats() {
    const attempts = selectAttempts();
    const valid = attempts.map(attemptCs).filter(Number.isFinite);
    el.count.textContent = String(attempts.length);
    el.mean.textContent = valid.length ? formatCentiseconds(averageCentis(valid)) : '—';
    el.best.textContent = valid.length ? formatCentiseconds(Math.min(...valid)) : '—';
    el.last5.textContent = lastAverage(attempts,5);
    el.subStats.textContent = `Ultime 3: ${lastAverage(attempts,3)} · Ultime 12: ${lastAverage(attempts,12)} · Ao5 gara: ${averageOfFive(attempts)}`;
    el.historyCaption.textContent = `${attempts.length} ${attempts.length === 1 ? 'prova salvata' : 'prove salvate'} sul dispositivo · le statistiche riguardano l'atleta selezionato.`;
  }
  function formatDate(s) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short'}).format(d);
  }
  function renderHistory() {
    const attempts = selectAttempts();
    el.resultsBody.replaceChildren();
    if (!attempts.length) {
      const row = document.createElement('tr'); const td=document.createElement('td');
      td.colSpan=5;td.className='empty';td.textContent='Nessuna prova registrata. Pronti a iniziare?';row.append(td);el.resultsBody.append(row);return;
    }
    attempts.slice(-35).reverse().forEach((a,i) => {
      const row = document.createElement('tr');
      const number = document.createElement('td'); number.textContent=`#${attempts.length-i}`;
      const time = document.createElement('td');time.className='time-cell';time.textContent=formatAttempt(a);
      time.title=a.scramble ? `Scramble: ${a.scramble}` : 'Scramble non disponibile';
      const penalty=document.createElement('td');penalty.textContent= a.penalty==='plus2' ? '+2 s' : a.penalty==='dnf' ? 'DNF' : 'Valida';
      const date=document.createElement('td');date.className='date-cell';date.textContent=formatDate(a.at);
      const actions=document.createElement('td');const div=document.createElement('div');div.className='result-actions';
      const plus=document.createElement('button');plus.type='button';plus.textContent='+2';plus.title='Applica o rimuovi penalità +2 s';plus.classList.toggle('active',a.penalty==='plus2');plus.addEventListener('click',()=>setPenalty(a.id,a.penalty==='plus2'?'none':'plus2'));
      const dnf=document.createElement('button');dnf.type='button';dnf.textContent='DNF';dnf.className='dnf';dnf.classList.toggle('active',a.penalty==='dnf');dnf.title='Segna o rimuovi DNF';dnf.addEventListener('click',()=>setPenalty(a.id,a.penalty==='dnf'?'none':'dnf'));
      const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.className='remove';remove.title='Elimina questa prova';remove.setAttribute('aria-label','Elimina questa prova');remove.addEventListener('click',()=>deleteAttempt(a.id));
      div.append(plus,dnf,remove);actions.append(div);row.append(number,time,penalty,date,actions);el.resultsBody.append(row);
    });
  }
  function refreshResults() { renderStats();renderHistory(); }
  function setPenalty(id,penalty) { const a=data.attempts.find(a=>a.id===id);if(!a || phase==='running')return;a.penalty=penalty;save();refreshResults(); }
  function deleteAttempt(id) {if(phase==='running')return; const a=data.attempts.find(a=>a.id===id);if(!a)return;if(!confirm('Eliminare questa prova?'))return;data.attempts=data.attempts.filter(a=>a.id!==id);save();refreshResults();toast('Prova eliminata');}
  function renderStudents() {
    el.studentSelect.replaceChildren();
    for (const student of data.students) { const option=document.createElement('option');option.value=student.id;option.textContent=student.name;el.studentSelect.append(option); }
    el.studentSelect.value=data.selectedStudentId;
  }
  function toast(message) {el.toast.textContent=message;el.toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.toast.classList.remove('show'),2600);}

  function randomIndex(max) {
    if (globalThis.crypto?.getRandomValues) {
      const range = 0x100000000;
      const limit = range - (range % max);
      const bucket = new Uint32Array(1);
      do {crypto.getRandomValues(bucket);} while (bucket[0] >= limit);
      return bucket[0] % max;
    }
    return Math.floor(Math.random()*max);
  }
  function makeScramble(count) {
    const axes = [['R','L'],['U','D'],['F','B']];
    const modifiers=['',"'",'2'];
    let previousAxis=-1;
    const moves=[];
    for(let i=0;i<count;i++) {
      let axis=randomIndex(2); // select among the two axes that differ from the last
      if(previousAxis!==-1)axis=Array.from({length:3},(_,j)=>j).filter(j=>j!==previousAxis)[axis];
      else axis=randomIndex(3);
      moves.push(axes[axis][randomIndex(2)]+modifiers[randomIndex(3)]);
      previousAxis=axis;
    }
    return moves.join(' ');
  }
  function renderScramble() {
    el.scrambleText.replaceChildren();
    for (const move of currentScramble.split(' ')) {
      const span=document.createElement('span');span.className='move';span.textContent=move;el.scrambleText.append(span);
    }
  }
  function setScramble() { currentScramble=makeScramble(data.settings.scrambleLength);renderScramble(); }

  function soundReady() {tone(660,.075,'sine',.065);setTimeout(()=>tone(900,.075,'sine',.045),88);}
  function soundStart() {tone(920,.085,'triangle',.075);}
  function soundStop() {tone(620,.12,'sine',.095);setTimeout(()=>tone(420,.15,'sine',.075),100);}
  function soundInspection() {tone(650,.13,'square',.045);}
  function ensureAudio() {
    if (!data.settings.sound)return;
    try { if(!audioContext)audioContext=new (window.AudioContext||window.webkitAudioContext)();if(audioContext.state==='suspended')audioContext.resume().catch(()=>{}); }
    catch(error) {console.warn('Audio non disponibile:',error);}
  }
  function tone(freq,duration,kind='sine',volume=.06) {
    if(!data.settings.sound)return;
    try {
      ensureAudio();if(!audioContext)return;
      const oscillator=audioContext.createOscillator(),gain=audioContext.createGain(),now=audioContext.currentTime;
      oscillator.type=kind;oscillator.frequency.setValueAtTime(freq,now);
      gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(volume,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
      oscillator.connect(gain);gain.connect(audioContext.destination);oscillator.start(now);oscillator.stop(now+duration+.01);
    } catch(error) {console.warn('Tono non disponibile:',error);}
  }
  function clearArming() {if(armingTimer!==null){clearTimeout(armingTimer);armingTimer=null;}}
  function updateButtons() {
    const busy = phase==='holding'||phase==='armed'||phase==='running';
    el.newScramble.disabled=busy;el.scrambleLength.disabled=busy;el.studentSelect.disabled=busy;
    el.addStudent.disabled=busy;el.renameStudent.disabled=busy;el.clearResults.disabled=busy;
    el.inspection.disabled=busy;
  }
  function updateSensorClasses() {
    for(const side of ['left','right']) {
      const pad=side==='left'?el.padLeft:el.padRight;
      pad.classList.toggle('pressed',down(side));
      pad.classList.toggle('armed',phase==='armed'&&down(side));
      pad.setAttribute('aria-pressed',String(down(side)));
    }
    el.dot.className='status-indicator'+(phase==='holding'?' holding':phase==='armed'?' armed':phase==='running'?' running':'');
    el.center.classList.toggle('is-ready',phase==='armed');
    el.center.classList.toggle('is-running',phase==='running');
    el.center.classList.toggle('is-inspection',inspectionStartedAt!==null&&phase!=='running');
    updateButtons();
  }
  function setStatus(s,hint='') {el.status.textContent=s;el.hint.textContent=hint;}
  function resetToIdle() {
    clearArming();phase='idle';
    setStatus(inspectionStartedAt!==null?'ISPEZIONE IN CORSO':'APPOGGIA ENTRAMBI GLI INDICI',inspectionStartedAt!==null?'Poi tieni premuti i due sensori':'Tieni premuto fino al verde');
    updateSensorClasses();
  }
  function beginHolding() {
    if(phase!=='idle')return;
    phase='holding';
    if(inspectionStartedAt===null)el.display.textContent='0.00';
    setStatus('PREPARATI…','Mantieni entrambi gli indici');
    updateSensorClasses();
    clearArming();
    armingTimer=setTimeout(()=>{
      armingTimer=null;
      if(phase==='holding'&&bothDown()) {phase='armed';setStatus('PRONTO · VIA!','Stacca almeno un indice');updateSensorClasses();soundReady();}
    },HOLD_MS);
  }
  async function requestWakeLock() {
    try {if('wakeLock'in navigator&&!wakeLock)wakeLock=await navigator.wakeLock.request('screen');}catch(error){/* Il dispositivo può non supportare la funzione. */}
  }
  async function releaseWakeLock() {try {if(wakeLock)await wakeLock.release();}catch(error){}finally{wakeLock=null;}}
  function startSolve() {
    if(phase!=='armed')return;
    // Capture the clock immediately, before changing the interface or playing a sound.
    startAt=performance.now();
    if(inspectionStartedAt!==null) {
      const elapsed=startAt-inspectionStartedAt;
      pendingPenalty=elapsed>=17000?'dnf':elapsed>=15000?'plus2':'none';
      inspectionStartedAt=null;
      el.inspection.textContent='Avvia ispezione · 15 s';
    } else pendingPenalty='none';
    phase='running';hasClearedSensors=bothUp();
    el.display.textContent='0.00';
    setStatus('CRONOMETRO AVVIATO','Rilascia entrambi i sensori prima di fermarti');
    updateSensorClasses();soundStart();requestWakeLock();scheduleFrame();
  }
  function finishSolve() {
    if(phase!=='running'||!hasClearedSensors)return;
    const end=performance.now();
    stoppedMs=Math.max(0,end-startAt);
    phase='finished';releaseWakeLock();
    el.display.textContent=formatMs(stoppedMs);
    if(stoppedMs<100) {
      setStatus('PROVA ANNULLATA','Contatto troppo breve: nessun tempo registrato');
      tone(280,.13,'sine',.05);
    } else {
      const attempt={id:newId(),studentId:data.selectedStudentId,at:new Date().toISOString(),elapsedMs:stoppedMs,penalty:pendingPenalty,scramble:currentScramble};
      data.attempts.push(attempt);
      if(data.attempts.length>20000)data.attempts.shift();
      save();refreshResults();soundStop();
      setStatus(pendingPenalty==='dnf'?'DNF · ISPEZIONE SCADUTA':pendingPenalty==='plus2'?'TEMPO REGISTRATO · +2 s':'TEMPO REGISTRATO',`Prova #${selectAttempts().length} salvata`);
      if(data.settings.autoScramble)setScramble();
    }
    updateSensorClasses();
  }
  function onSensorChange(releaseWasCancelled=false) {
    if(phase==='running') {
      if(bothUp())hasClearedSensors=true;
      if(bothDown()&&hasClearedSensors)finishSolve();
      else if(!hasClearedSensors)setStatus('CRONOMETRO AVVIATO','Prima rilascia entrambi i sensori');
      else setStatus('IN CORSA…','Tocca entrambi i sensori per fermare');
    } else if(phase==='armed') {
      if(!bothDown()) {if(releaseWasCancelled)resetToIdle();else startSolve();}
    } else if(phase==='holding') {
      if(!bothDown())resetToIdle();
    } else if(phase==='finished') {
      if(bothUp())resetToIdle();
    } else if(phase==='idle'&&bothDown())beginHolding();
    updateSensorClasses();
  }
  function scheduleFrame() {
    if(frameHandle!==null)return;
    frameHandle=requestAnimationFrame(tick);
  }
  function tick() {
    frameHandle=null;
    const now=performance.now();
    if(phase==='running')el.display.textContent=formatMs(now-startAt);
    else if(inspectionStartedAt!==null) {
      const elapsed=now-inspectionStartedAt;
      el.display.textContent=(Math.max(0,15000-elapsed)/1000).toFixed(1);
      if(elapsed>=8000&&!inspectionBeeps.eight){inspectionBeeps.eight=true;soundInspection();}
      if(elapsed>=12000&&!inspectionBeeps.twelve){inspectionBeeps.twelve=true;soundInspection();}
      if(elapsed>=15000&&!inspectionBeeps.fifteen){inspectionBeeps.fifteen=true;tone(400,.25,'sawtooth',.04);}
      if(elapsed>=17000&&!inspectionBeeps.seventeen){inspectionBeeps.seventeen=true;tone(270,.3,'sawtooth',.045);}
      if(phase==='idle')setStatus(elapsed>=17000?'DNF · ISPEZIONE SCADUTA':elapsed>=15000?'+2 S · OLTRE 15 SECONDI':'ISPEZIONE IN CORSO',elapsed>=17000?'Se parti, il tentativo sarà DNF':elapsed>=15000?'Partenza con penalità di 2 secondi':'Appoggia gli indici per prepararti');
      el.inspectionLabel.textContent=elapsed>=17000?'Ispezione oltre 17 s · DNF':elapsed>=15000?'Ispezione oltre 15 s · +2':`Tempo trascorso: ${(elapsed/1000).toFixed(1)} s`;
    }
    if(phase==='running'||inspectionStartedAt!==null)scheduleFrame();
  }
  function toggleInspection() {
    if(phase==='running'||phase==='armed'||phase==='holding')return;
    if(inspectionStartedAt!==null) {
      inspectionStartedAt=null;el.inspection.textContent='Avvia ispezione · 15 s';el.inspectionLabel.textContent='Ispezione facoltativa, disattivata';
      el.display.textContent=stoppedMs?formatMs(stoppedMs):'0.00';resetToIdle();return;
    }
    if(phase==='finished'&&!bothUp()){toast('Solleva prima entrambe le dita');return;}
    phase='idle';inspectionStartedAt=performance.now();inspectionBeeps={eight:false,twelve:false,fifteen:false,seventeen:false};
    el.inspection.textContent='Annulla ispezione';
    setStatus('ISPEZIONE IN CORSO','Appoggia entrambi gli indici per prepararti');
    updateSensorClasses();ensureAudio();scheduleFrame();
  }
  function handlePointer(side, event, kind) {
    if(event.pointerType==='mouse'&&event.button!==0&&kind==='down')return;
    if(kind==='down') {
      event.preventDefault();
      touches[side].add(event.pointerId);
      try{event.currentTarget.setPointerCapture(event.pointerId);}catch(error){}
      ensureAudio();onSensorChange();
    }else{
      if(touches[side].delete(event.pointerId)) {event.preventDefault();onSensorChange(kind==='cancel');}
    }
  }
  for(const [side,pad] of [['left',el.padLeft],['right',el.padRight]]) {
    pad.addEventListener('pointerdown',event=>handlePointer(side,event,'down'));
    pad.addEventListener('pointerup',event=>handlePointer(side,event,'up'));
    pad.addEventListener('pointercancel',event=>handlePointer(side,event,'cancel'));
    pad.addEventListener('lostpointercapture',event=>{if(touches[side].delete(event.pointerId))onSensorChange(true);});
    // Prevent synthetic click from triggering any other interaction.
    pad.addEventListener('contextmenu',event=>event.preventDefault());
  }
  function keyboardTargetIsInput(event) {return ['INPUT','TEXTAREA','SELECT','BUTTON'].includes(event.target?.tagName)||event.target?.isContentEditable||el.studentDialog.open||el.info.open;}
  window.addEventListener('keydown',event=>{
    const key=event.key.toLowerCase(),side=key==='a'?'left':key==='l'?'right':null;
    if(!side||keyboardTargetIsInput(event)||event.repeat)return;
    event.preventDefault();keysDown[side]=true;ensureAudio();onSensorChange();
  });
  window.addEventListener('keyup',event=>{
    const key=event.key.toLowerCase(),side=key==='a'?'left':key==='l'?'right':null;
    if(!side||!keysDown[side])return;
    event.preventDefault();keysDown[side]=false;onSensorChange();
  });
  window.addEventListener('blur',()=>{
    keysDown.left=false;keysDown.right=false;touches.left.clear();touches.right.clear();
    if(phase==='armed'||phase==='holding')resetToIdle();else if(phase==='running')hasClearedSensors=true;
    else if(phase==='finished')resetToIdle();updateSensorClasses();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&phase==='running'){requestWakeLock();scheduleFrame();}});

  function applyTheme() {document.body.classList.toggle('light',!data.settings.dark);el.theme.textContent=data.settings.dark?'☀':'☾';el.theme.title=data.settings.dark?'Passa al tema chiaro':'Passa al tema scuro';}
  function applySound() {el.sound.textContent=data.settings.sound?'♫':'♩';el.sound.title=data.settings.sound?'Disattiva suoni':'Attiva suoni';el.sound.setAttribute('aria-label',el.sound.title);}
  function addStudentDialog(rename) {
    if(phase==='running'||phase==='armed'||phase==='holding')return;
    editingStudent=rename;
    el.studentDialogTitle.textContent=rename?'Rinomina atleta':'Nuovo atleta';
    el.studentName.value=rename?(data.students.find(s=>s.id===data.selectedStudentId)?.name||''):'';
    el.studentDialog.showModal();setTimeout(()=>el.studentName.focus(),70);
  }
  function saveStudent(event) {
    event.preventDefault();const name=el.studentName.value.trim().replace(/\s+/g,' ');
    if(!name)return;
    if(editingStudent){const selected=data.students.find(s=>s.id===data.selectedStudentId);if(selected)selected.name=name;}
    else {const id=newId();data.students.push({id,name});data.selectedStudentId=id;}
    save();renderStudents();refreshResults();el.studentDialog.close();toast(editingStudent?'Nome aggiornato':'Atleta aggiunto');
  }
  function download(name,contents,type) {
    const blob=new Blob([contents],{type});const url=URL.createObjectURL(blob);
    const anchor=document.createElement('a');anchor.href=url;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function csvSafe(value) {
    let text=String(value??'');
    if(/^[\s]*[=+@\-\t\r]/.test(text))text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  }
  function exportCsv() {
    const studentMap=new Map(data.students.map(s=>[s.id,s.name]));
    const header=['Atleta','Data/ora','Prova','Tempo netto (s)','Penalità','Tempo finale (s)','Scramble Singmaster'];
    const attemptCounters=new Map();
    const rows=data.attempts.map(a=>{
      const n=(attemptCounters.get(a.studentId)||0)+1;attemptCounters.set(a.studentId,n);
      return [studentMap.get(a.studentId)||'Sconosciuto',formatDate(a.at),n,(visibleCentiseconds(a.elapsedMs)/100).toFixed(2).replace('.',','),a.penalty==='plus2'?'+2':a.penalty==='dnf'?'DNF':'—',a.penalty==='dnf'?'DNF':(attemptCs(a)/100).toFixed(2).replace('.',','),a.scramble||''].map(csvSafe).join(';');
    });
    download(`SPEEDCUBING-risultati-${new Date().toISOString().slice(0,10)}.csv`,'\uFEFF'+[header.map(csvSafe).join(';'),...rows].join('\r\n'),'text/csv;charset=utf-8');
    toast(`CSV esportato: ${data.attempts.length} prove`);
  }
  function exportBackup() {download(`SPEEDCUBING-backup-${new Date().toISOString().slice(0,10)}.json`,JSON.stringify({app:'SPEEDCUBING!',exportedAt:new Date().toISOString(),data},null,2),'application/json');toast('Backup JSON esportato');}
  async function importBackup(file) {
    try {
      if(!file || file.size>10*1024*1024)throw new Error('Il file è troppo grande.');
      const parsed=JSON.parse(await file.text());
      const incoming=parsed?.data;
      if(parsed?.app!=='SPEEDCUBING!'||!incoming||!Array.isArray(incoming.students)||!Array.isArray(incoming.attempts)||!incoming.students.length)throw new Error('Questo non è un backup valido di SPEEDCUBING!.');
      if(!confirm(`Importare il backup con ${incoming.students.length} atleti e ${incoming.attempts.length} prove?\n\nATTENZIONE: sostituirà i dati presenti su questo dispositivo.`))return;
      localStorage.setItem(STORE_KEY,JSON.stringify(incoming));
      data=loadData();applyTheme();applySound();renderStudents();refreshResults();
      el.scrambleLength.value=String(data.settings.scrambleLength);el.autoScramble.checked=data.settings.autoScramble;setScramble();toast('Backup importato correttamente');
    } catch(error) {alert(`Impossibile importare il backup.\n${error.message}`);}
    finally {el.importFile.value='';}
  }

  el.studentSelect.addEventListener('change',()=>{data.selectedStudentId=el.studentSelect.value;save();refreshResults();});
  el.addStudent.addEventListener('click',()=>addStudentDialog(false));
  el.renameStudent.addEventListener('click',()=>addStudentDialog(true));
  el.studentForm.addEventListener('submit',saveStudent);
  $('cancelStudentBtn').addEventListener('click',()=>el.studentDialog.close());
  el.newScramble.addEventListener('click',()=>{setScramble();toast('Nuovo scramble generato');});
  el.scrambleLength.addEventListener('change',()=>{data.settings.scrambleLength=Number(el.scrambleLength.value)===20?20:25;save();setScramble();});
  el.copyScramble.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(currentScramble);toast('Scramble copiato');}catch(error){toast('Copia non disponibile in questo browser');}});
  el.autoScramble.addEventListener('change',()=>{data.settings.autoScramble=el.autoScramble.checked;save();});
  el.theme.addEventListener('click',()=>{data.settings.dark=!data.settings.dark;save();applyTheme();});
  el.sound.addEventListener('click',()=>{data.settings.sound=!data.settings.sound;save();applySound();if(data.settings.sound){ensureAudio();tone(720,.09);}});
  el.fullscreen.addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast('Usa “Aggiungi alla schermata Home” per la modalità app.');}catch(error){toast('Schermo intero non supportato');}});
  el.inspection.addEventListener('click',toggleInspection);
  el.infoButton.addEventListener('click',()=>el.info.showModal());
  $('closeInfoBtn').addEventListener('click',()=>el.info.close());$('closeInfoBottomBtn').addEventListener('click',()=>el.info.close());
  el.exportCsv.addEventListener('click',exportCsv);el.exportBackup.addEventListener('click',exportBackup);
  el.importBackup.addEventListener('click',()=>el.importFile.click());
  el.importFile.addEventListener('change',event=>importBackup(event.target.files?.[0]));
  el.clearResults.addEventListener('click',()=>{
    const student=data.students.find(s=>s.id===data.selectedStudentId);
    const attempts=selectAttempts();if(!attempts.length){toast('Nessuna prova da eliminare');return;}
    if(confirm(`Eliminare tutte le ${attempts.length} prove di ${student?.name||'questo atleta'}?\n\nL'operazione non può essere annullata. Prima puoi salvare un backup.`)){
      data.attempts=data.attempts.filter(a=>a.studentId!==data.selectedStudentId);save();refreshResults();toast('Prove dell’atleta eliminate');
    }
  });

  function init() {
    renderStudents();applyTheme();applySound();
    el.scrambleLength.value=String(data.settings.scrambleLength);el.autoScramble.checked=data.settings.autoScramble;
    setScramble();refreshResults();updateSensorClasses();
    if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(error=>console.warn('PWA offline:',error));
  }
  init();
  // Read-only diagnostics to simplify device testing.
  Object.defineProperty(window,'SPEEDCUBING_DEBUG',{value:Object.freeze({get phase(){return phase;},get attempts(){return data.attempts.length;},get scramble(){return currentScramble;}})});
})();
