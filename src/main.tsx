import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RaceConfig } from './sim/types';
import { RaceScreen } from './ui/RaceScreen';
import { Setup } from './ui/Setup';
import './styles.css';

function App() {
  const [cfg, setCfg] = useState<RaceConfig | null>(null);
  const [last, setLast] = useState<RaceConfig | undefined>();
  const [raceId, setRaceId] = useState(0);
  if (!cfg)
    return (
      <Setup
        initial={last}
        onStart={(c) => {
          setLast(c);
          setRaceId((n) => n + 1);
          setCfg(c);
        }}
      />
    );
  return <RaceScreen key={raceId} cfg={cfg} onExit={() => setCfg(null)} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
