import { useState, useEffect } from 'react';
import api from '../../utils/api';
import { useTheme } from '../../context/ThemeContext';

const NoticiasPreview = () => {
  const [noticias, setNoticias] = useState([]);
  const [modalNoticia, setModalNoticia] = useState(null);
  const { dark } = useTheme();
  const API_URL = import.meta.env.VITE_API_URL;

  useEffect(() => {
    const fetchNoticias = async () => {
      try {
        const res = await api.get('/api/noticias?limit=3&estado=publicada');
        setNoticias(res.data.data || []);
      } catch (err) {
        console.error('Error cargando noticias:', err);
      }
    };
    fetchNoticias();
  }, []);

  if (noticias.length === 0) return null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
      <h2 className="section-title" style={{ color: dark ? '#f1f5f9' : '#111827' }}>📰 Últimas noticias</h2>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {noticias.map(noticia => (
          <div key={noticia.id} className="bg-white dark:bg-gray-800 rounded-2xl overflow-hidden shadow-lg transition-transform hover:-translate-y-1">
            {noticia.imagen_url && (
              <img 
                src={`${API_URL}${noticia.imagen_url}`} 
                alt={noticia.titulo} 
                className="w-full h-48 object-cover" 
              />
            )}
            <div className="p-4">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white line-clamp-2">{noticia.titulo}</h3>
              <p className="text-gray-600 dark:text-gray-300 text-sm mt-2 line-clamp-3">{noticia.contenido}</p>
              <button
                onClick={() => setModalNoticia(noticia)}
                className="mt-4 text-blue-600 dark:text-blue-400 font-semibold hover:underline"
              >
                Leer más →
              </button>
            </div>
          </div>
        ))}
      </div>

      {modalNoticia && (
        <div
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
          onClick={() => setModalNoticia(null)}
        >
          <div
            className="bg-white dark:bg-gray-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 relative"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => setModalNoticia(null)}
              className="absolute top-4 right-4 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 text-2xl"
            >
              &times;
            </button>
            {modalNoticia.imagen_url && (
              <img 
                src={`${API_URL}${modalNoticia.imagen_url}`} 
                alt={modalNoticia.titulo} 
                className="w-full h-64 object-cover rounded-xl mb-4" 
              />
            )}
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{modalNoticia.titulo}</h2>
            <div className="mt-4 text-gray-700 dark:text-gray-300 whitespace-pre-line">
              {modalNoticia.contenido}
            </div>
            <button
              onClick={() => setModalNoticia(null)}
              className="mt-6 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default NoticiasPreview;