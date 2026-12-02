import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { instalarProteccionNumeros } from './utils/proteccionNumeros'

// Los campos numéricos solo cambian por teclado (no por flechas ni ruedita del mouse)
instalarProteccionNumeros()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
