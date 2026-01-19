
import React, { useState, useEffect, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { Play, Square, Plus, Minus, Music2, Download, Info, X, Volume2 } from 'lucide-react';

// --- TYPES ---
enum TimeSignature {
  TWO_FOUR = '2/4',
  THREE_FOUR = '3/4',
  FOUR_FOUR = '4/4',
  SIX_EIGHT = '6/8',
}

enum Subdivision {
  QUARTER = 1,
  EIGHTH = 2,
  TRIPLET = 3,
  SIXTEENTH = 4,
}

// --- CONSTANTS ---
const VIOLIN_DRONES = [
  { label: 'G', frequency: 196.00 },
  { label: 'D', frequency: 293.66 },
  { label: 'A', frequency: 440.00 },
  { label: 'E', frequency: 659.25 },
];

const TEMPO_MARKINGS = [
  { name: 'Grave', min: 20, max: 40 },
  { name: 'Largo', min: 40, max: 60 },
  { name: 'Adagio', min: 66, max: 76 },
  { name: 'Andante', min: 76, max: 108 },
  { name: 'Moderato', min: 108, max: 120 },
  { name: 'Allegro', min: 120, max: 156 },
  { name: 'Vivace', min: 156, max: 176 },
  { name: 'Presto', min: 168, max: 200 },
];

// --- AUDIO ENGINE ---
class AudioEngine {
  private audioContext: AudioContext | null = null;
  private nextNoteTime: number = 0;
  private timerID: any = null;
  private lookahead: number = 25.0;
  private scheduleAheadTime: number = 0.1;
  private bpm: number = 120;
  private subdivision: Subdivision = Subdivision.QUARTER;
  private timeSignature: TimeSignature = TimeSignature.FOUR_FOUR;
  private currentBeat: number = 0;
  private currentSubBeat: number = 0;
  private onBeatCallback: (beat: number, subBeat: number) => void = () => {};
  private droneOscillator: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;

  private init() {
    if (!this.audioContext) {
      this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume();
    }
  }

  setCallback(callback: (beat: number, subBeat: number) => void) {
    this.onBeatCallback = callback;
  }

  updateParams(bpm: number, timeSig: TimeSignature, subdiv: Subdivision) {
    this.bpm = bpm;
    this.timeSignature = timeSig;
    this.subdivision = subdiv;
  }

  private getBeatsPerMeasure(): number {
    switch (this.timeSignature) {
      case TimeSignature.TWO_FOUR: return 2;
      case TimeSignature.THREE_FOUR: return 3;
      case TimeSignature.FOUR_FOUR: return 4;
      case TimeSignature.SIX_EIGHT: return 6;
      default: return 4;
    }
  }

  private scheduleNote(beat: number, subBeat: number, time: number) {
    if (!this.audioContext) return;
    const osc = this.audioContext.createOscillator();
    const envelope = this.audioContext.createGain();
    const isFirstBeat = beat === 0 && subBeat === 0;
    const isQuarterBeat = subBeat === 0;
    osc.frequency.value = isFirstBeat ? 1200 : isQuarterBeat ? 800 : 600;
    envelope.gain.value = 1;
    envelope.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    osc.connect(envelope);
    envelope.connect(this.audioContext.destination);
    osc.start(time);
    osc.stop(time + 0.1);
    this.onBeatCallback(beat, subBeat);
  }

  private scheduler() {
    while (this.nextNoteTime < this.audioContext!.currentTime + this.scheduleAheadTime) {
      this.scheduleNote(this.currentBeat, this.currentSubBeat, this.nextNoteTime);
      this.advanceNote();
    }
    this.timerID = setTimeout(() => this.scheduler(), this.lookahead);
  }

  private advanceNote() {
    const secondsPerBeat = 60.0 / this.bpm;
    const subdivisionMultiplier = 1 / this.subdivision;
    this.nextNoteTime += subdivisionMultiplier * secondsPerBeat;
    this.currentSubBeat++;
    if (this.currentSubBeat >= this.subdivision) {
      this.currentSubBeat = 0;
      this.currentBeat++;
      if (this.currentBeat >= this.getBeatsPerMeasure()) {
        this.currentBeat = 0;
      }
    }
  }

  start() {
    this.init();
    if (this.timerID) return;
    this.currentBeat = 0;
    this.currentSubBeat = 0;
    this.nextNoteTime = this.audioContext!.currentTime + 0.05;
    this.scheduler();
  }

  stop() {
    if (this.timerID) {
      clearTimeout(this.timerID);
      this.timerID = null;
    }
  }

  startDrone(freq: number) {
    this.init();
    this.stopDrone();
    this.droneOscillator = this.audioContext!.createOscillator();
    this.droneGain = this.audioContext!.createGain();
    this.droneOscillator.type = 'sawtooth';
    this.droneOscillator.frequency.value = freq;
    const filter = this.audioContext!.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1000;
    this.droneGain.gain.setValueAtTime(0, this.audioContext!.currentTime);
    this.droneGain.gain.linearRampToValueAtTime(0.15, this.audioContext!.currentTime + 0.1);
    this.droneOscillator.connect(filter);
    filter.connect(this.droneGain);
    this.droneGain.connect(this.audioContext!.destination);
    this.droneOscillator.start();
  }

  stopDrone() {
    if (this.droneOscillator && this.droneGain) {
      const now = this.audioContext!.currentTime;
      this.droneGain.gain.linearRampToValueAtTime(0, now + 0.1);
      this.droneOscillator.stop(now + 0.2);
      this.droneOscillator = null;
      this.droneGain = null;
    }
  }
}

const audioEngine = new AudioEngine();

// --- COMPONENTS ---

const MetronomeUI = () => {
  const [bpm, setBpm] = useState(120);
  const [isPlaying, setIsPlaying] = useState(false);
  const [timeSignature, setTimeSignature] = useState(TimeSignature.FOUR_FOUR);
  const [subdivision, setSubdivision] = useState(Subdivision.QUARTER);
  const [currentBeat, setCurrentBeat] = useState(-1);

  useEffect(() => {
    audioEngine.setCallback((beat, sub) => {
      if (sub === 0) setCurrentBeat(beat);
    });
  }, []);

  useEffect(() => {
    audioEngine.updateParams(bpm, timeSignature, subdivision);
  }, [bpm, timeSignature, subdivision]);

  const toggle = () => {
    if (isPlaying) {
      audioEngine.stop();
      setCurrentBeat(-1);
    } else {
      audioEngine.start();
    }
    setIsPlaying(!isPlaying);
  };

  const beatsArray = Array.from({ length: parseInt(timeSignature.split('/')[0]) || 4 }, (_, i) => i);

  return (
    <div className="bg-slate-800/50 backdrop-blur-md rounded-3xl p-8 border border-slate-700 shadow-2xl mb-6">
      <div className="text-center mb-6">
        <h2 className="text-amber-400 font-serif text-2xl italic">Maestro Metronome</h2>
        <p className="text-slate-500 text-xs uppercase tracking-widest mt-1">
          {TEMPO_MARKINGS.find(m => bpm >= m.min && bpm <= m.max)?.name || 'Custom'}
        </p>
      </div>

      <div className="flex flex-col items-center mb-8">
        <div className="flex items-center gap-6">
          <button onClick={() => setBpm(b => Math.max(20, b-1))} className="p-3 bg-slate-700 rounded-full"><Minus size={20}/></button>
          <div className="text-7xl font-bold font-serif w-32 text-center">{bpm}</div>
          <button onClick={() => setBpm(b => Math.min(280, b+1))} className="p-3 bg-slate-700 rounded-full"><Plus size={20}/></button>
        </div>
        <input type="range" min="20" max="280" value={bpm} onChange={e => setBpm(parseInt(e.target.value))} className="w-full mt-6 h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer" />
      </div>

      <div className="flex justify-center gap-3 mb-8">
        {beatsArray.map(b => (
          <div key={b} className={`w-10 h-3 rounded-full transition-all ${currentBeat === b ? (b === 0 ? 'bg-amber-400 scale-110' : 'bg-white') : 'bg-slate-700'}`} />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-4 mb-8">
        <select value={timeSignature} onChange={e => setTimeSignature(e.target.value as TimeSignature)} className="bg-slate-700 rounded-lg p-3 text-sm outline-none">
          {Object.values(TimeSignature).map(v => <option key={v} value={v}>{v}</option>)}
        </select>
        <select value={subdivision} onChange={e => setSubdivision(parseInt(e.target.value))} className="bg-slate-700 rounded-lg p-3 text-sm outline-none">
          <option value={Subdivision.QUARTER}>Quarter</option>
          <option value={Subdivision.EIGHTH}>Eighths</option>
          <option value={Subdivision.TRIPLET}>Triplets</option>
          <option value={Subdivision.SIXTEENTH}>Sixteenths</option>
        </select>
      </div>

      <button onClick={toggle} className={`w-full py-4 rounded-2xl flex items-center justify-center gap-3 font-bold text-xl transition-all ${isPlaying ? 'bg-rose-500 shadow-rose-900/20' : 'bg-amber-400 text-slate-900 shadow-amber-900/20 shadow-lg'}`}>
        {isPlaying ? <Square fill="currentColor" size={24}/> : <Play fill="currentColor" size={24}/>}
        {isPlaying ? '停止' : '开始'}
      </button>
    </div>
  );
};

const DroneUI = () => {
  const [active, setActive] = useState(null);
  const toggle = (label, freq) => {
    if (active === label) {
      audioEngine.stopDrone();
      setActive(null);
    } else {
      audioEngine.startDrone(freq);
      setActive(label);
    }
  };
  return (
    <div className="bg-slate-800/30 border border-slate-700/50 p-6 rounded-3xl">
      <div className="flex items-center gap-2 mb-4">
        <Volume2 className="text-amber-400" size={18} />
        <h3 className="text-slate-300 font-semibold">小提琴定音空弦音</h3>
      </div>
      <div className="grid grid-cols-4 gap-3">
        {VIOLIN_DRONES.map(d => (
          <button key={d.label} onClick={() => toggle(d.label, d.frequency)} className={`aspect-square rounded-xl flex flex-col items-center justify-center transition-all ${active === d.label ? 'bg-amber-400 text-slate-900' : 'bg-slate-700 text-slate-300'}`}>
            <span className="text-xl font-bold font-serif">{d.label}</span>
            <span className="text-[9px] opacity-60">{d.frequency}Hz</span>
          </button>
        ))}
      </div>
    </div>
  );
};

const App = () => {
  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center py-10 px-4">
      <div className="fixed top-0 left-0 w-full h-full overflow-hidden pointer-events-none opacity-10">
        <div className="absolute -top-1/4 -left-1/4 w-1/2 h-1/2 bg-amber-500 rounded-full blur-[120px]" />
        <div className="absolute -bottom-1/4 -right-1/4 w-1/2 h-1/2 bg-rose-500 rounded-full blur-[120px]" />
      </div>
      
      <main className="relative z-10 w-full max-w-md">
        <header className="flex flex-col items-center mb-8 text-center">
          <div className="bg-amber-400/10 p-4 rounded-full mb-3">
            <Music2 className="text-amber-400" size={32} />
          </div>
          <h1 className="text-3xl font-serif font-bold tracking-tight">Virtuoso</h1>
          <p className="text-slate-500 text-xs mt-1 uppercase tracking-widest">专业级小提琴练琴助手</p>
        </header>

        <MetronomeUI />
        <DroneUI />
        
        <footer className="mt-10 text-center text-slate-600 text-[10px] uppercase tracking-[0.2em]">
          精准节奏 · 完美音准 · 极简美学
        </footer>
      </main>
    </div>
  );
};

// --- RENDER ---
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
