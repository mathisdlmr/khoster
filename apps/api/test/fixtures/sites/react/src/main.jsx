import { createRoot } from 'react-dom/client';

// VITE_GREETING comes from the app's build variables (khoster.json buildEnv).
const greeting = import.meta.env.VITE_GREETING ?? 'Bonjour';
createRoot(document.getElementById('root')).render(<h1>{greeting} depuis React</h1>);
