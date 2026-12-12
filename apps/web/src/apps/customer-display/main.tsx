import { createRoot } from 'react-dom/client';
import '../../design-system/base.css';
import './display.css';
import { applyTheme } from '../../shared/theme';
import { registerSW } from '../../shared/pwa';
import { App } from './App';

applyTheme();
registerSW();
createRoot(document.getElementById('root')!).render(<App />);
