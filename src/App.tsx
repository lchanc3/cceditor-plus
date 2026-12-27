import { useCallback, useState } from 'react';

import { AISettings, loadSettings, saveSettings } from './ai';
import { CardEditor } from './components/CardEditor';
import { SettingsDialog } from './components/SettingsDialog';
import { StartScreen } from './components/StartScreen';
import { useEndpoint } from './hooks/useEndpoint';
import { useWide } from './hooks/useWide';
import { CardState, CardStore, createCardStore } from './state/cardStore';

/** Which card is open, and the settings, which are the only thing to outlive it. */
export default function App() {
  const [card, setCard] = useState<CardStore | null>(null);
  const [settings, setSettings] = useState<AISettings>(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const endpoint = useEndpoint(settings);
  const wide = useWide();

  const open = useCallback((next: CardState) => setCard(createCardStore(next)), []);
  const showSettings = () => setSettingsOpen(true);

  return (
    <>
      {card ? (
        <CardEditor
          key={card.id}
          store={card}
          settings={settings}
          endpoint={endpoint}
          wide={wide}
          onSettings={showSettings}
          onClose={() => setCard(null)}
        />
      ) : (
        <StartScreen wide={wide} onOpen={open} onSettings={showSettings} />
      )}

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          setSettings(next);
          saveSettings(next);
          setSettingsOpen(false);
        }}
      />
    </>
  );
}
