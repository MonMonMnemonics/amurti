import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import "./App.css";
import QrReader from "./pages/QrReader";
import QrMaker from "./pages/QrMaker";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/reader" element={<QrReader/>}/>
        <Route path="/maker" element={<QrMaker/>}/>
        <Route path="*" element={<Navigate to="/reader" replace/>}/>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
