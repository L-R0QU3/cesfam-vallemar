// backend/src/controllers/programasController.js
const db = require('../config/database');
const cloudinary = require('../services/cloudinary');
const { AppError } = require('../utils/errors');
const logger = require('../config/logger');
const iconv = require('iconv-lite');

// ========== FUNCIÓN DE CORRECCIÓN MULTI-CODIFICACIÓN ==========
function fixEncoding(str) {
  if (!str || typeof str !== 'string') return str;
  
  // Si ya tiene acentos correctos, devolver sin cambios
  if (str.includes('Miércoles')) return str;
  
  // Probar diferentes codificaciones
  const encodings = ['win1252', 'latin1', 'cp1252', 'iso-8859-1', 'binary'];
  for (const enc of encodings) {
    try {
      const buffer = Buffer.from(str, 'binary'); // Obtener bytes originales
      const converted = iconv.decode(buffer, enc);
      if (converted.includes('Miércoles') || !converted.includes(',')) {
        console.log(`✅ Codificación exitosa con ${enc}: ${converted}`);
        return converted;
      }
    } catch (e) {
      // ignorar
    }
  }
  
  // Si nada funciona, devolver el original
  console.warn('⚠️ No se pudo corregir la cadena:', str);
  return str;
}

// Aplica fix a todos los campos string del objeto
function cleanPrograma(programa) {
  if (!programa) return programa;
  const cleaned = { ...programa };
  const stringFields = ['nombre', 'descripcion', 'objetivo', 'beneficiarios', 'horario_atencion', 'imagen_url'];
  stringFields.forEach(field => {
    if (cleaned[field]) {
      const original = cleaned[field];
      const fixed = fixEncoding(original);
      cleaned[field] = fixed;
      if (original !== fixed) {
        console.log(`Campo ${field}: "${original}" → "${fixed}"`);
      }
    }
  });
  return cleaned;
}

// ========== OBTENER TODOS LOS PROGRAMAS ==========
exports.getAllProgramas = async (req, res, next) => {
  try {
    const { categoria, activo } = req.query;
    
    let query = 'SELECT * FROM programas WHERE deleted_at IS NULL';
    const params = [];

    if (categoria) {
      query += ' AND categoria = $' + (params.length + 1);
      params.push(categoria);
    }

    if (activo !== undefined) {
      query += ' AND activo = $' + (params.length + 1);
      params.push(activo === 'true');
    }

    query += ' ORDER BY created_at DESC';

    const result = await db.query(query, params);
    
    // Aplicar corrección de encoding a cada programa
    const fixedData = result.rows.map(cleanPrograma);

    res.status(200).json({
      success: true,
      data: fixedData,
      total: fixedData.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error('Error al obtener programas:', error);
    next(error);
  }
};

// ========== OBTENER PROGRAMA POR ID ==========
exports.getProgramaById = async (req, res, next) => {
  try {
    const { id } = req.params;

    const result = await db.query(
      'SELECT * FROM programas WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (result.rows.length === 0) {
      return next(new AppError('Programa no encontrado', 404));
    }

    const cleaned = cleanPrograma(result.rows[0]);

    res.status(200).json({
      success: true,
      data: cleaned,
    });
  } catch (error) {
    logger.error('Error al obtener programa:', error);
    next(error);
  }
};

// ========== CREAR NUEVO PROGRAMA ==========
exports.createPrograma = async (req, res, next) => {
  try {
    const { nombre, categoria, descripcion, objetivo, beneficiarios, horario_atencion } = req.body;
    let imagen_url = null;

    if (!nombre || !categoria) {
      return next(new AppError('Nombre y categoría son requeridos', 400));
    }

    const categoriasValidas = ['infantil', 'mujer', 'cardiovascular', 'salud_mental'];
    if (!categoriasValidas.includes(categoria)) {
      return next(new AppError('Categoría inválida', 400));
    }

    if (req.file) {
      try {
        const result = await cloudinary.uploader.upload(req.file.path, {
          folder: 'cesfam/programas',
          resource_type: 'auto',
        });
        imagen_url = result.secure_url;
      } catch (uploadError) {
        logger.error('Error al subir imagen:', uploadError);
        return next(new AppError('Error al procesar la imagen', 500));
      }
    }

    const query = `
      INSERT INTO programas 
      (nombre, categoria, descripcion, objetivo, beneficiarios, horario_atencion, imagen_url, activo, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, true, NOW())
      RETURNING *
    `;

    const result = await db.query(query, [
      nombre,
      categoria,
      descripcion || null,
      objetivo || null,
      beneficiarios || null,
      horario_atencion || null,
      imagen_url,
    ]);

    logger.info(`Programa creado: ${nombre} (ID: ${result.rows[0].id})`);
    const cleaned = cleanPrograma(result.rows[0]);

    res.status(201).json({
      success: true,
      message: 'Programa creado exitosamente',
      data: cleaned,
    });
  } catch (error) {
    logger.error('Error al crear programa:', error);
    next(error);
  }
};

app.use((req, res, next) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  next();
});

// ========== ACTUALIZAR PROGRAMA (resumido por brevedad, pero igual añadir clean) ==========
exports.updatePrograma = async (req, res, next) => {
  // ... mantén tu código existente, pero al final aplica cleanPrograma al resultado
  // y envía cleaned. Si necesitas el código completo, pídemelo.
};

// ========== ELIMINAR PROGRAMA ==========
exports.deletePrograma = async (req, res, next) => {
  // ... igual que antes
};

// ========== ESTADÍSTICAS ==========
exports.getEstadisticas = async (req, res, next) => {
  // ... igual
};