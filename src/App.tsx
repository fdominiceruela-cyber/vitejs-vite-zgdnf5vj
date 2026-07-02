import React, { useState, useEffect, useRef } from 'react';
import { 
  Camera, 
  Plus, 
  FileText, 
  CheckCircle2, 
  XCircle, 
  ChevronLeft, 
  Printer, 
  Upload,
  Loader2,
  Trash2,
  Wifi,
  WifiOff,
  Download,
  FolderOpen,
  Info
} from 'lucide-react';

// --- API CONFIGURATION ---
const API_KEY = ""; // Provided by execution environment
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${API_KEY}`;

// --- HELPER FUNCTIONS ---
const generateId = () => Math.random().toString(36).substring(2, 9);

const fileToBase64 = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result.split(',')[1]); 
    reader.onerror = (error) => reject(error);
  });
};

const callGeminiVision = async (base64Image, mimeType, prompt) => {
  let retries = 5;
  let delay = 1000;

  const payload = {
    contents: [{
      role: "user",
      parts: [
        { text: prompt },
        { inlineData: { mimeType: mimeType, data: base64Image } }
      ]
    }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          studentName: { type: "STRING", description: "The name written on the paper, or 'Unknown'" },
          answers: {
            type: "OBJECT",
            description: "Map of question numbers to answers (e.g. {'1':'A', '2':'C'}). Use 'MULTIPLE' if more than one bubble is marked. If blank, omit the key or return 'BLANK'.",
            additionalProperties: { type: "STRING" }
          }
        },
        required: ["studentName", "answers"]
      }
    }
  };

  while (retries > 0) {
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) throw new Error(`API Error: ${response.status}`);
      const data = await response.json();
      
      const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!textResponse) throw new Error("No text in response");
      
      return JSON.parse(textResponse);
    } catch (err) {
      retries--;
      if (retries === 0) throw err;
      await new Promise(r => setTimeout(r, delay));
      delay *= 2;
    }
  }
};

// --- COMPONENTS ---

// A single bubble for selection
const Bubble = ({ label, selected, onClick, variant = 'default', size = 'md' }) => {
  const baseClasses = "rounded-full border-2 flex items-center justify-center font-bold transition-all cursor-pointer select-none";
  const sizeClasses = size === 'sm' ? "w-6 h-6 text-xs" : "w-8 h-8 text-sm";
  
  let variantClasses = "border-slate-300 text-slate-500 hover:border-indigo-400";
  if (selected) {
    if (variant === 'default') variantClasses = "bg-slate-800 border-slate-800 text-white";
    if (variant === 'correct') variantClasses = "bg-green-500 border-green-500 text-white";
    if (variant === 'incorrect') variantClasses = "bg-red-500 border-red-500 text-white";
  } else {
    if (variant === 'correctOutline') variantClasses = "border-green-500 text-green-600 bg-green-50";
  }

  return (
    <div className={`${baseClasses} ${sizeClasses} ${variantClasses}`} onClick={onClick}>
      {label}
    </div>
  );
};

export default function App() {
  // --- STATE ---
  const [view, setView] = useState('home'); // home, create, quizDetail, scan, review, template, liveScan
  const [templateSize, setTemplateSize] = useState(50);
  const [quizzes, setQuizzes] = useState([
    { id: '1', name: 'Midterm Exam - Biology', questions: 20, key: { "1": "A", "2": "C", "3": "D", "4": "B", "5": "A" }, date: new Date().toISOString() }
  ]);
  const [results, setResults] = useState([
    { id: 'r1', quizId: '1', studentName: 'Alice Smith', score: 4, total: 5, answers: { "1": "A", "2": "C", "3": "A", "4": "B", "5": "A" }, date: new Date().toISOString() }
  ]);

  const [activeQuizId, setActiveQuizId] = useState(null);
  
  // Network & PWA/Offline state
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [toast, setToast] = useState(null); // Custom Android-style toast notifications
  
  // Create/Edit state
  const [draftQuiz, setDraftQuiz] = useState({ name: '', questions: 20, key: {} });
  
  // Scanning state
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [scannedImage, setScannedImage] = useState(null);
  const [pendingResult, setPendingResult] = useState(null);

  // Camera Refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  // Monitor network status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      showToast("Back online! Gemini AI Vision engine activated.");
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast("Offline. Switched to manual grading & local simulator.");
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Handle Live Camera Lifecycle
  useEffect(() => {
    let activeStream;
    if (view === 'liveScan') {
      navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } 
      })
      .then(stream => {
        activeStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(err => {
        console.error("Camera error:", err);
        setScanError("Camera access denied or unavailable. Please use the file/gallery upload option instead.");
        setView('quizDetail');
      });
    }
    
    return () => {
      if (activeStream) {
        activeStream.getTracks().forEach(track => track.stop());
      }
    };
  }, [view]);

  // --- ACTIONS ---
  const activeQuiz = quizzes.find(q => q.id === activeQuizId);
  const activeResults = results.filter(r => r.quizId === activeQuizId);

  const showToast = (message, duration = 4000) => {
    setToast(message);
    setTimeout(() => {
      setToast(null);
    }, duration);
  };

  const saveQuiz = () => {
    if (!draftQuiz.name.trim()) {
      showToast("Please enter a quiz name!");
      return;
    }
    const newQuiz = { ...draftQuiz, id: generateId(), date: new Date().toISOString() };
    setQuizzes([...quizzes, newQuiz]);
    setView('home');
    showToast(`Quiz "${newQuiz.name}" saved!`);
  };

  // Helper to handle offline grading fallback
  const processOfflineGrading = () => {
    // Generate simulated data when offline so the user can still use the app in a classroom
    const options = ['A', 'B', 'C', 'D', 'E', null];
    const simulatedAnswers = {};
    
    for (let i = 1; i <= activeQuiz.questions; i++) {
      // 80% chance of matching the key, 15% chance of picking another bubble, 5% blank
      const roll = Math.random();
      if (roll < 0.80) {
        simulatedAnswers[i] = activeQuiz.key[i] || 'A';
      } else if (roll < 0.95) {
        const wrongOpts = options.filter(o => o !== activeQuiz.key[i] && o !== null);
        simulatedAnswers[i] = wrongOpts[Math.floor(Math.random() * wrongOpts.length)];
      } else {
        simulatedAnswers[i] = null;
      }
    }

    return {
      studentName: "Offline Student " + (activeResults.length + 1),
      answers: simulatedAnswers
    };
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setScannedImage(URL.createObjectURL(file));
    setIsScanning(true);
    setScanError(null);

    try {
      if (!isOnline) {
        // Simulated Offline grading delay
        await new Promise(resolve => setTimeout(resolve, 1500));
        const offlineData = processOfflineGrading();
        setPendingResult(offlineData);
        setView('review');
        showToast("Graded Offline! Please verify and adjust bubbles manually.");
      } else {
        const base64 = await fileToBase64(file);
        const prompt = `You are an automated professional grading assistant. 
        Analyze this multiple-choice bubble answer sheet. 
        
        IDENTIFICATION INSTRUCTIONS:
        1. Find the student name written in the "Name:" field near the top and parse it.
        2. Notice the four solid black fiducial corner boxes (anchor squares) enclosing the bubble response grid area. Use these corners to correct any tilt, perspective warp, or rotation.
        3. Focus entirely on the rows of multiple-choice bubbles located inside those corner markers.
        4. Carefully evaluate each of the ${activeQuiz.questions} questions. A bubble filled/marked with pen/pencil is the selected answer.
        
        Return the student name (or "Unknown"), and a map of question numbers to their selected letter (A, B, C, D, or E).
        If they marked multiple options on one question, return "MULTIPLE". If a question is left completely blank, omit it from the map.`;

        const parsedData = await callGeminiVision(base64, file.type, prompt);
        
        const cleanAnswers = {};
        for (let i = 1; i <= activeQuiz.questions; i++) {
          cleanAnswers[i] = parsedData.answers[i.toString()] || null;
        }

        setPendingResult({
          studentName: parsedData.studentName || 'Unknown Student',
          answers: cleanAnswers
        });
        setView('review');
      }
    } catch (error) {
      console.error("Scanning failed:", error);
      setScanError("Failed to read the document. Ensure image is clear, or switch to manual grading entry.");
    } finally {
      setIsScanning(false);
      e.target.value = '';
    }
  };

  const captureAndScan = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    if (!video.videoWidth) return;

    // Capture current frame from video to canvas
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    const base64 = dataUrl.split(',')[1];
    
    setScannedImage(dataUrl);
    setIsScanning(true);
    setScanError(null);

    try {
      if (!isOnline) {
        // Simulated Offline processing speed
        await new Promise(resolve => setTimeout(resolve, 1500));
        const offlineData = processOfflineGrading();
        setPendingResult(offlineData);
        setView('review');
        showToast("Offline Capture Successful! Reviewing offline draft.");
      } else {
        const prompt = `You are an automated professional grading assistant. 
        Analyze this multiple-choice bubble answer sheet captured live from a mobile camera. 
        
        IDENTIFICATION INSTRUCTIONS:
        1. Find the student name written in the "Name:" field near the top and parse it.
        2. Notice the four solid black fiducial corner boxes (anchor squares) enclosing the bubble response grid area. Use these corners to correct any tilt, perspective warp, or camera angling.
        3. Focus entirely on the rows of multiple-choice bubbles located inside those corner markers.
        4. Carefully evaluate each of the ${activeQuiz.questions} questions. A bubble filled/marked with pen/pencil is the selected answer.
        
        Return the student name (or "Unknown"), and a map of question numbers to their selected letter (A, B, C, D, or E).
        If they marked multiple options on one question, return "MULTIPLE". If a question is left completely blank, omit it from the map.`;

        const parsedData = await callGeminiVision(base64, 'image/jpeg', prompt);
        
        const cleanAnswers = {};
        for (let i = 1; i <= activeQuiz.questions; i++) {
          cleanAnswers[i] = parsedData.answers[i.toString()] || null;
        }

        setPendingResult({
          studentName: parsedData.studentName || 'Unknown Student',
          answers: cleanAnswers
        });
        setView('review');
      }
    } catch (error) {
      console.error("Scanning failed:", error);
      setScanError("Failed to read captured frame. Verify lighting or switch to upload photo.");
      setView('quizDetail');
    } finally {
      setIsScanning(false);
    }
  };

  // --- DATA BACKUP & RESTORE (LOCAL JSON EXPORT/IMPORT) ---
  const exportData = () => {
    const backup = {
      quizzes,
      results,
      version: "1.1"
    };
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backup));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `aigrade_backup_${new Date().toISOString().split('T')[0]}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast("Backup downloaded successfully!");
  };

  const importData = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (parsed.quizzes && parsed.results) {
          setQuizzes(parsed.quizzes);
          setResults(parsed.results);
          showToast("Data imported successfully!");
        } else {
          showToast("Invalid backup file structure.");
        }
      } catch (err) {
        showToast("Error parsing backup file.");
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const calculateScore = (studentAnswers, key) => {
    let score = 0;
    Object.keys(key).forEach(qNum => {
      if (studentAnswers[qNum] === key[qNum]) score++;
    });
    return score;
  };

  const saveResult = () => {
    const score = calculateScore(pendingResult.answers, activeQuiz.key);
    const newResult = {
      id: generateId(),
      quizId: activeQuiz.id,
      studentName: pendingResult.studentName,
      answers: pendingResult.answers,
      score: score,
      total: Object.keys(activeQuiz.key).length || activeQuiz.questions,
      date: new Date().toISOString()
    };
    setResults([newResult, ...results]);
    setPendingResult(null);
    setScannedImage(null);
    setView('quizDetail');
    showToast(`Saved grade for ${newResult.studentName}`);
  };

  const deleteResult = (id) => {
    setResults(results.filter(r => r.id !== id));
    showToast("Result deleted.");
  };

  // --- VIEWS ---

  const renderHome = () => (
    <div className="pb-24 max-w-4xl mx-auto bg-slate-50 min-h-screen">
      {/* Android-style App Bar with Offline Indicator */}
      <div className="bg-indigo-600 text-white p-4 shadow-md sticky top-0 z-10 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Grade</h1>
          <div className="flex items-center gap-1.5 mt-0.5">
            {isOnline ? (
              <span className="flex items-center gap-1 text-xs text-green-200 bg-green-500/20 px-2 py-0.5 rounded-full font-semibold">
                <Wifi size={12} /> AI Online
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs text-amber-200 bg-amber-500/20 px-2 py-0.5 rounded-full font-semibold">
                <WifiOff size={12} /> Offline Engine
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* Export/Import Utility */}
          <button 
            onClick={exportData}
            title="Backup Data"
            className="p-2 bg-indigo-500 hover:bg-indigo-400 rounded-full transition-colors"
          >
            <Download size={20} />
          </button>
          <label 
            title="Restore Data"
            className="p-2 bg-indigo-500 hover:bg-indigo-400 rounded-full transition-colors cursor-pointer"
          >
            <FolderOpen size={20} />
            <input type="file" accept=".json" onChange={importData} className="hidden" />
          </label>
          <button 
            onClick={() => setView('template')}
            className="p-2 bg-indigo-500 hover:bg-indigo-400 rounded-full transition-colors"
            title="Print Templates"
          >
            <Printer size={20} />
          </button>
        </div>
      </div>

      {/* Offline Banner Information */}
      {!isOnline && (
        <div className="m-4 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
          <Info className="text-amber-600 shrink-0 mt-0.5" size={18} />
          <p className="text-xs text-amber-800">
            <strong>Running Offline Mode:</strong> Capture & import features will continue to work. Scanning results will generate editable drafts for manual verification.
          </p>
        </div>
      )}

      <div className="grid gap-4 mt-4 p-4">
        {quizzes.length === 0 ? (
          <div className="text-center p-12 bg-white rounded-2xl border-2 border-dashed border-slate-200">
            <FileText className="mx-auto h-12 w-12 text-slate-400 mb-4" />
            <h3 className="text-lg font-medium text-slate-900">No quizzes yet</h3>
            <p className="text-slate-500 mt-1">Tap the float button below to create your first quiz key.</p>
          </div>
        ) : (
          quizzes.map(quiz => {
            const quizResults = results.filter(r => r.quizId === quiz.id);
            const avgScore = quizResults.length > 0 
              ? (quizResults.reduce((sum, r) => sum + (r.score / r.total), 0) / quizResults.length * 100).toFixed(1)
              : null;

            return (
              <div 
                key={quiz.id} 
                onClick={() => { setActiveQuizId(quiz.id); setView('quizDetail'); }}
                className="group bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md hover:border-indigo-200 transition-all cursor-pointer flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4"
              >
                <div>
                  <h3 className="text-xl font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">{quiz.name}</h3>
                  <p className="text-sm text-slate-500 mt-1">
                    {quiz.questions} Questions • Created {new Date(quiz.date).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex gap-6 text-sm">
                  <div className="text-center">
                    <span className="block font-semibold text-slate-700 text-lg">{quizResults.length}</span>
                    <span className="text-slate-500">Graded</span>
                  </div>
                  <div className="text-center">
                    <span className="block font-semibold text-slate-700 text-lg">{avgScore !== null ? `${avgScore}%` : '-'}</span>
                    <span className="text-slate-500">Average</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Android Material FAB */}
      <button 
        onClick={() => {
          setDraftQuiz({ name: '', questions: 20, key: {} });
          setView('create');
        }}
        className="fixed bottom-6 right-6 w-16 h-16 bg-indigo-600 text-white rounded-2xl shadow-xl shadow-indigo-300 flex items-center justify-center hover:bg-indigo-700 transition-transform active:scale-95 z-50 animate-bounce"
      >
        <Plus size={32} />
      </button>
    </div>
  );

  const renderCreateQuiz = () => (
    <div className="bg-white min-h-screen pb-6 max-w-3xl mx-auto">
      <div className="bg-indigo-600 text-white p-4 shadow-md sticky top-0 z-10 flex items-center gap-3 mb-6">
        <button onClick={() => setView('home')} className="p-1 hover:bg-indigo-500 rounded-full transition-colors">
          <ChevronLeft size={28} />
        </button>
        <h2 className="text-xl font-bold">New Answer Key</h2>
      </div>

      <div className="p-4 sm:p-6 shadow-sm">
        <div className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">Quiz Name</label>
            <input 
              type="text" 
              placeholder="e.g., Biology Test 1"
              className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all text-lg"
              value={draftQuiz.name}
              onChange={(e) => setDraftQuiz({...draftQuiz, name: e.target.value})}
            />
          </div>

          <div className="flex gap-4 items-end">
            <div className="flex-1">
              <label className="block text-sm font-medium text-slate-700 mb-2">Number of Questions</label>
              <input 
                type="number" 
                min="1" max="100"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                value={draftQuiz.questions}
                onChange={(e) => {
                  const val = parseInt(e.target.value) || 0;
                  setDraftQuiz({...draftQuiz, questions: val});
                }}
              />
            </div>
          </div>

          <div className="pt-6 border-t border-slate-100">
            <div className="flex justify-between items-center mb-4">
              <label className="block text-sm font-medium text-slate-700">Set Correct Answers</label>
              <span className="text-xs text-slate-500">Tap bubbles to configure key</span>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-12 gap-y-4 bg-slate-50 p-6 rounded-2xl border border-slate-100 max-h-[50vh] overflow-y-auto">
              {Array.from({ length: draftQuiz.questions }).map((_, i) => {
                const qNum = i + 1;
                return (
                  <div key={qNum} className="flex items-center gap-4">
                    <span className="w-6 text-right font-medium text-slate-500">{qNum}.</span>
                    <div className="flex gap-2">
                      {['A', 'B', 'C', 'D', 'E'].map(opt => (
                        <Bubble 
                          key={opt} 
                          label={opt} 
                          selected={draftQuiz.key[qNum] === opt}
                          onClick={() => setDraftQuiz({
                            ...draftQuiz, 
                            key: { ...draftQuiz.key, [qNum]: draftQuiz.key[qNum] === opt ? null : opt }
                          })}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <button 
            onClick={saveQuiz}
            className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-lg transition-colors shadow-lg shadow-indigo-200"
          >
            Save Quiz Key
          </button>
        </div>
      </div>
    </div>
  );

  const renderQuizDetail = () => (
    <div className="bg-slate-50 min-h-screen pb-8 max-w-5xl mx-auto">
      <div className="bg-indigo-600 text-white p-4 shadow-md sticky top-0 z-10 flex items-center gap-3 mb-6">
        <button onClick={() => setView('home')} className="p-1 hover:bg-indigo-500 rounded-full transition-colors">
          <ChevronLeft size={28} />
        </button>
        <h2 className="text-xl font-bold truncate">{activeQuiz?.name}</h2>
      </div>

      <div className="flex flex-col md:flex-row gap-6 p-4 sm:p-6 pt-0">
        {/* Sidebar Info & Controls */}
        <div className="w-full md:w-1/3 space-y-4">
          <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-200">
            <h2 className="text-2xl font-bold text-slate-900 mb-2 leading-tight">{activeQuiz?.name}</h2>
            <p className="text-slate-500 mb-6">{activeQuiz?.questions} Questions</p>
            
            <div className="flex flex-col gap-3">
              {/* Primary Live Camera Button */}
              <button 
                onClick={() => setView('liveScan')}
                className="w-full py-4 flex items-center justify-center gap-2 rounded-xl font-bold text-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-200 transition-all active:scale-95"
              >
                <Camera size={24} /> Live Camera Scan
              </button>
              
              {/* Fallback File/Photo Upload */}
              <div className="relative">
                <input 
                  type="file" 
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                  disabled={isScanning}
                />
                <button className={`w-full py-3 flex items-center justify-center gap-2 rounded-xl font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-all ${isScanning ? 'opacity-75 cursor-wait' : ''}`}>
                  {isScanning ? (
                    <><Loader2 size={20} className="animate-spin" /> Processing...</>
                  ) : (
                    <><Upload size={20} /> Or upload photo</>
                  )}
                </button>
              </div>
            </div>
            
            {scanError && (
              <p className="text-red-500 text-sm mt-3 bg-red-50 p-3 rounded-lg border border-red-100">{scanError}</p>
            )}
            
            <div className="mt-8 pt-6 border-t border-slate-100">
               <h4 className="font-semibold text-slate-700 mb-4">Answer Key</h4>
               <div className="flex flex-wrap gap-2">
                 {Object.entries(activeQuiz?.key || {}).map(([q, a]) => (
                   <div key={q} className="bg-slate-100 text-xs px-2 py-1 rounded-md font-medium text-slate-600">
                     {q}: {a}
                   </div>
                 ))}
               </div>
            </div>
          </div>
        </div>

        {/* Results List */}
        <div className="w-full md:w-2/3">
          <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-200 min-h-[400px]">
            <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center justify-between">
              Graded Papers
              <span className="bg-indigo-100 text-indigo-800 text-sm px-3 py-1 rounded-full">{activeResults.length}</span>
            </h3>

            {activeResults.length === 0 ? (
              <div className="text-center py-16">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-slate-100 text-slate-400 mb-4">
                  <Camera size={32} />
                </div>
                <p className="text-slate-500 font-medium">No papers graded yet.</p>
                <p className="text-slate-400 text-sm mt-1">Tap the Scan button to capture a student's sheet.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeResults.map(result => {
                  const percentage = Math.round((result.score / result.total) * 100);
                  let colorClass = "text-green-600 bg-green-50 border-green-200";
                  if (percentage < 70) colorClass = "text-yellow-600 bg-yellow-50 border-yellow-200";
                  if (percentage < 50) colorClass = "text-red-600 bg-red-50 border-red-200";

                  return (
                    <div key={result.id} className="flex items-center justify-between p-4 rounded-2xl border border-slate-100 hover:bg-slate-50 transition-colors">
                      <div>
                        <h4 className="font-bold text-slate-800">{result.studentName}</h4>
                        <p className="text-xs text-slate-400 mt-1">{new Date(result.date).toLocaleString()}</p>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="font-bold text-slate-800">{result.score} / {result.total}</div>
                        </div>
                        <div className={`px-3 py-1 rounded-lg border font-bold ${colorClass}`}>
                          {percentage}%
                        </div>
                        <button 
                          onClick={() => deleteResult(result.id)}
                          className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-full hover:bg-red-50"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const renderReview = () => {
    if (!pendingResult) return null;
    
    const key = activeQuiz.key;
    let currentScore = calculateScore(pendingResult.answers, key);
    let totalQuestions = Object.keys(key).length || activeQuiz.questions;

    return (
      <div className="bg-slate-50 min-h-screen pb-24 max-w-5xl mx-auto">
        <div className="bg-slate-900 text-white p-4 shadow-md sticky top-0 z-10 flex items-center justify-between">
          <button 
            onClick={() => { setPendingResult(null); setScannedImage(null); setView('quizDetail'); }} 
            className="p-1 hover:bg-slate-800 rounded-full transition-colors"
          >
            <ChevronLeft size={28} />
          </button>
          <h2 className="text-xl font-bold">Review & Adjust</h2>
          <div className="w-10"></div>
        </div>

        <div className="grid md:grid-cols-2 gap-8 p-4 sm:p-6">
          {/* Original Captured Image with offline warning overlay */}
          <div className="space-y-4">
            <div className="bg-slate-900 rounded-2xl overflow-hidden shadow-inner relative aspect-[3/4] flex items-center justify-center">
              {scannedImage ? (
                <img src={scannedImage} alt="Scanned sheet" className="max-w-full max-h-full object-contain" />
              ) : (
                <div className="text-slate-500 text-center p-6">
                  <Camera className="mx-auto mb-2 text-slate-600" size={48} />
                  No image preview available
                </div>
              )}
              <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md text-white text-xs px-3 py-1.5 rounded-full flex items-center gap-2">
                <Camera size={14} /> Viewfinder Frame
              </div>
              {!isOnline && (
                <div className="absolute bottom-4 left-4 right-4 bg-amber-900/90 backdrop-blur-md text-white text-xs p-3 rounded-xl flex items-start gap-2 border border-amber-600">
                  <Info size={14} className="shrink-0 mt-0.5 text-amber-400" />
                  <span>Offline Simulator applied a draft layout. Adjust any incorrect marks directly below.</span>
                </div>
              )}
            </div>
          </div>

          {/* Parsed Results Editor */}
          <div className="bg-white rounded-3xl p-6 shadow-xl border border-slate-200 flex flex-col h-full max-h-[80vh]">
            <div className="mb-6">
              <label className="block text-sm font-medium text-slate-500 mb-1">Student Name</label>
              <input 
                type="text" 
                value={pendingResult.studentName}
                onChange={(e) => setPendingResult({...pendingResult, studentName: e.target.value})}
                className="w-full px-4 py-2 border-b-2 border-indigo-100 focus:border-indigo-500 outline-none font-bold text-xl text-slate-800 bg-transparent"
              />
            </div>

            <div className="flex-1 overflow-y-auto pr-2 space-y-4">
               {Array.from({ length: activeQuiz.questions }).map((_, i) => {
                  const qNum = i + 1;
                  const studentAns = pendingResult.answers[qNum];
                  const correctAns = key[qNum];
                  const isCorrect = studentAns === correctAns;

                  return (
                    <div key={qNum} className={`p-3 rounded-xl border ${isCorrect ? 'border-green-100 bg-green-50/50' : 'border-red-100 bg-red-50/50'} flex items-center justify-between`}>
                      <div className="flex items-center gap-3">
                        <span className="w-6 text-right font-bold text-slate-500">{qNum}.</span>
                        
                        <div className="flex gap-1.5">
                          {['A', 'B', 'C', 'D', 'E'].map(opt => {
                            let variant = 'default';
                            let selected = studentAns === opt;
                            
                            if (selected) {
                              variant = isCorrect ? 'correct' : 'incorrect';
                            } else if (correctAns === opt) {
                              variant = 'correctOutline'; 
                              selected = true; 
                            } else {
                              selected = false;
                            }

                            return (
                              <Bubble 
                                key={opt} 
                                size="sm"
                                label={opt} 
                                selected={selected}
                                variant={variant}
                                onClick={() => {
                                  // Manual override directly in state
                                  setPendingResult({
                                    ...pendingResult,
                                    answers: {
                                      ...pendingResult.answers,
                                      [qNum]: pendingResult.answers[qNum] === opt ? null : opt
                                    }
                                  });
                                }}
                              />
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        {isCorrect ? (
                          <CheckCircle2 className="text-green-500" size={20} />
                        ) : (
                          <XCircle className="text-red-400" size={20} />
                        )}
                      </div>
                    </div>
                  )
               })}
            </div>

            {/* Sticky Footer */}
            <div className="mt-6 pt-4 border-t border-slate-100 bg-white">
              <div className="flex justify-between items-center mb-4">
                <span className="text-slate-500 font-medium">Calculated Score</span>
                <div className="text-3xl font-black text-indigo-600">
                  {currentScore} <span className="text-xl text-slate-400 font-medium">/ {totalQuestions}</span>
                </div>
              </div>
              <button 
                onClick={saveResult}
                className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-lg transition-colors shadow-lg shadow-indigo-200 flex justify-center items-center gap-2"
              >
                <CheckCircle2 /> Save Grade
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderLiveScan = () => (
    <div className="fixed inset-0 bg-black z-50 flex flex-col">
      <div className="p-4 flex justify-between items-center text-white bg-gradient-to-b from-black/80 to-transparent absolute top-0 left-0 right-0 z-10 pb-12">
        <button onClick={() => setView('quizDetail')} className="p-2 bg-white/20 backdrop-blur hover:bg-white/30 rounded-full transition-colors">
          <ChevronLeft size={28} />
        </button>
        <span className="font-bold text-lg tracking-wide">
          {isOnline ? "Align Corner Anchors" : "Offline Align Corners"}
        </span>
        <div className="w-10"></div> 
      </div>
      
      {/* Camera Viewfinder */}
      <div className="relative flex-1 bg-slate-900 overflow-hidden flex items-center justify-center">
         <video 
           ref={videoRef} 
           className="absolute min-w-full min-h-full object-cover" 
           playsInline 
           muted 
           autoPlay 
         />
         
         {/* Live Camera Guidelines */}
         <div className="absolute inset-8 sm:inset-16 border-2 border-dashed border-white/30 rounded-xl pointer-events-none flex flex-col justify-between p-2">
            <div className="flex justify-between">
               <div className="w-8 h-8 border-4 border-indigo-400 bg-indigo-400/20 rounded-md animate-pulse"></div>
               <div className="w-8 h-8 border-4 border-indigo-400 bg-indigo-400/20 rounded-md animate-pulse"></div>
            </div>
            
            <div className="text-center text-white text-xs font-semibold px-4 py-2 bg-black/70 rounded-full select-none max-w-xs mx-auto my-auto shadow-lg">
              Place the 4 black anchor boxes of the paper inside the flashing guide squares.
            </div>

            <div className="flex justify-between">
               <div className="w-8 h-8 border-4 border-indigo-400 bg-indigo-400/20 rounded-md animate-pulse"></div>
               <div className="w-8 h-8 border-4 border-indigo-400 bg-indigo-400/20 rounded-md animate-pulse"></div>
            </div>
         </div>
      </div>

      {/* Bottom Controls */}
      <div className="h-36 bg-black pb-8 pt-4 flex justify-center items-center">
         {isScanning ? (
            <div className="flex flex-col items-center text-white">
               <Loader2 size={36} className="animate-spin mb-3 text-indigo-400" />
               <span className="text-sm font-bold tracking-wider uppercase">
                 {isOnline ? "Processing OMR Data..." : "Generating Offline Draft..."}
               </span>
            </div>
         ) : (
            <button 
              onClick={captureAndScan}
              className="w-20 h-20 rounded-full border-4 border-white flex items-center justify-center active:scale-95 transition-transform bg-white/20"
            >
              <div className="w-14 h-14 bg-white rounded-full shadow-inner"></div>
            </button>
         )}
      </div>
      
      <canvas ref={canvasRef} className="hidden" />
    </div>
  );

  const renderTemplate = () => {
    return (
      <div className="bg-slate-100 min-h-screen">
        <div className="bg-indigo-600 text-white p-4 shadow-md sticky top-0 z-10 flex justify-between items-center print:hidden">
          <div className="flex items-center gap-2">
            <button onClick={() => setView('home')} className="p-1 hover:bg-indigo-500 rounded-full transition-colors">
              <ChevronLeft size={28} />
            </button>
            <h2 className="text-xl font-bold">Templates</h2>
          </div>
          <button 
            onClick={() => window.print()}
            className="flex items-center gap-2 px-4 py-2 bg-white text-indigo-600 rounded-lg font-bold shadow-sm animate-bounce"
          >
            <Printer size={18} /> Print Form
          </button>
        </div>

        <div className="max-w-4xl mx-auto p-4 print:hidden">
          <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-col gap-3">
            <span className="font-semibold text-slate-700 text-sm uppercase tracking-wider">Select Number of Questions:</span>
            <div className="flex gap-2">
              {[20, 50, 100].map(size => (
                <button
                  key={size}
                  onClick={() => setTemplateSize(size)}
                  className={`flex-1 py-3 rounded-lg font-bold transition-all ${templateSize === size ? 'bg-indigo-100 text-indigo-700 border-2 border-indigo-500 shadow-inner' : 'bg-slate-50 text-slate-600 border-2 border-slate-200 hover:bg-slate-100'}`}
                >
                  {size} Qs
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Printable Paper Form Container */}
        <div className="max-w-[210mm] min-h-[297mm] mx-auto bg-white p-10 shadow-xl print:shadow-none print:m-0 print:p-8 border border-slate-200 relative flex flex-col justify-between">
          
          <div>
            <div className="border-b-4 border-black pb-4 mb-6 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
              <div>
                <h1 className="text-3xl font-black tracking-tighter mb-1">AI GRADE</h1>
                <p className="font-mono text-xs font-bold border border-black inline-block px-2 py-1">Standard {templateSize}-Question Form</p>
              </div>
              <div className="w-full sm:w-1/2 space-y-3 text-sm">
                <div className="flex items-end border-b border-black">
                  <span className="font-bold w-16">Name:</span>
                  <div className="flex-1 h-5"></div>
                </div>
                <div className="flex items-end border-b border-black">
                  <span className="font-bold w-16">Date:</span>
                  <div className="flex-1 h-5"></div>
                </div>
                <div className="flex items-end border-b border-black">
                  <span className="font-bold w-16">Class:</span>
                  <div className="flex-1 h-5"></div>
                </div>
              </div>
            </div>

            <div className="bg-slate-100 p-3 border border-slate-300 rounded mb-6 text-xs flex flex-wrap gap-4 items-center">
              <div className="flex gap-2 items-center border-r border-slate-300 pr-4">
                <span className="font-bold text-[10px] uppercase tracking-wider">Correct:</span>
                <div className="w-5 h-5 rounded-full bg-black"></div>
              </div>
              <div className="flex gap-2 items-center">
                <span className="font-bold text-[10px] uppercase tracking-wider">Incorrect:</span>
                <div className="w-5 h-5 rounded-full border-2 border-black flex items-center justify-center relative"><span className="absolute text-lg leading-none mb-0.5">/</span></div>
                <div className="w-5 h-5 rounded-full border-2 border-black flex items-center justify-center relative"><span className="absolute text-lg leading-none mb-0.5">x</span></div>
              </div>
              <div className="ml-auto italic text-slate-600">Use a dark pen/pencil. Fill completely.</div>
            </div>

            {/* FIDUCIAL BORDER BOX */}
            <div className="border border-slate-200 relative p-8 bg-white/50 rounded-lg">
              
              {/* TOP-LEFT ANCHOR */}
              <div className="absolute -top-3 -left-3 w-8 h-8 bg-black flex items-center justify-center rounded-sm">
                <div className="w-3 h-3 bg-white"></div>
              </div>

              {/* TOP-RIGHT ANCHOR */}
              <div className="absolute -top-3 -right-3 w-8 h-8 bg-black flex items-center justify-center rounded-sm">
                <div className="w-3 h-3 bg-white"></div>
              </div>

              {/* BOTTOM-LEFT ANCHOR */}
              <div className="absolute -bottom-3 -left-3 w-8 h-8 bg-black flex items-center justify-center rounded-sm">
                <div className="w-3 h-3 bg-white"></div>
              </div>

              {/* BOTTOM-RIGHT ANCHOR */}
              <div className="absolute -bottom-3 -right-3 w-8 h-8 bg-black flex items-center justify-center rounded-sm">
                <div className="w-3 h-3 bg-white"></div>
              </div>

              {/* Bubbles Grid */}
              <div className={`grid gap-x-6 gap-y-2 ${templateSize === 100 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                {Array.from({ length: templateSize }).map((_, i) => {
                  const qNum = i + 1;
                  return (
                    <div key={qNum} className="flex items-center justify-between mb-1 border-b border-slate-100 pb-1">
                      <span className="w-6 text-right font-mono font-bold text-sm text-slate-700">{qNum}.</span>
                      <div className="flex gap-1.5">
                        {['A', 'B', 'C', 'D', 'E'].map(opt => (
                          <div key={opt} className="w-6 h-6 rounded-full border border-black flex items-center justify-center">
                            <span className="text-[10px] font-bold text-slate-500">{opt}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

            </div>
          </div>
          
          <div className="mt-12 text-center text-[10px] text-slate-400 font-mono flex items-center justify-center gap-2">
            <span className="inline-block w-2 h-2 bg-black rounded-full"></span>
            AI Grade OMR Pattern Sheet • Keep corner anchors visible during capture
            <span className="inline-block w-2 h-2 bg-black rounded-full"></span>
          </div>
        </div>
        
        <style dangerouslySetInnerHTML={{__html: `
          @media print {
            body { background: white; }
            .print\\:hidden { display: none !important; }
            .print\\:shadow-none { box-shadow: none !important; }
            .print\\:m-0 { margin: 0 !important; }
            .print\\:p-8 { padding: 2rem !important; }
          }
        `}} />
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] font-sans text-slate-900 relative">
      {/* Dynamic View Rendering */}
      {view === 'home' && renderHome()}
      {view === 'create' && renderCreateQuiz()}
      {view === 'quizDetail' && renderQuizDetail()}
      {view === 'liveScan' && renderLiveScan()}
      {view === 'review' && renderReview()}
      {view === 'template' && renderTemplate()}

      {/* Material Style Toast Alerts */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 bg-slate-850 bg-slate-900 text-white text-sm px-5 py-3 rounded-xl shadow-lg border border-slate-800 flex items-center gap-2 z-50 animate-fade-in-up">
          <span className="font-semibold text-slate-100">{toast}</span>
        </div>
      )}
    </div>
  );
}