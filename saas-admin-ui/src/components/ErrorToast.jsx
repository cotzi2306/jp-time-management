import { useState, useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';

export default function ErrorToast() {
  const [error, setError] = useState(null);

  useEffect(() => {
    let timer;
    const handleApiError = (event) => {
      setError(event.detail);
      clearTimeout(timer);
      timer = setTimeout(() => setError(null), 6000); // Se oculta a los 6 segundos
    };

    window.addEventListener('api-error', handleApiError);
    return () => {
      window.removeEventListener('api-error', handleApiError);
      clearTimeout(timer);
    };
  }, []);

  if (!error) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 max-w-md bg-red-50 border border-red-200 text-red-800 rounded-xl shadow-lg p-4 flex items-start gap-3">
      <AlertCircle size={20} className="text-red-600 shrink-0 mt-0.5" />
      <div className="flex-1 text-sm">
        <p className="font-bold text-red-900">Error ({error.code})</p>
        <p className="text-red-700 mt-0.5">{error.message}</p>
      </div>
      <button
        onClick={() => setError(null)}
        className="text-red-400 hover:text-red-700 transition cursor-pointer"
      >
        <X size={18} />
      </button>
    </div>
  );
}