import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { StoreProvider } from './store';
import { CustomerProvider } from './customer-store';
import './styles/styles.css';
import './styles/motion.css';
import './styles/readability.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><StoreProvider><CustomerProvider><App /></CustomerProvider></StoreProvider></React.StrictMode>);
