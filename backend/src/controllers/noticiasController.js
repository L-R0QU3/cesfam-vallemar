const db = require('../config/database');
const logger = require('../config/logger');

// Obtener noticias con filtros (paginación, categoría, estado)
exports.getNoticias = async (req, res, next) => {
  try {
    const { limit = 10, page = 1, categoria, estado } = req.query;
    const offset = (page - 1) * limit;

    let query = 'SELECT * FROM noticias WHERE 1=1';
    const params = [];

    if (categoria) {
      query += ' AND categoria = $' + (params.length + 1);
      params.push(categoria);
    }
    if (estado) {
      query += ' AND estado = $' + (params.length + 1);
      params.push(estado);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2);
    params.push(limit, offset);

    const result = await db.query(query, params);
    const totalResult = await db.query('SELECT COUNT(*) FROM noticias');

    res.json({
      success: true,
      data: result.rows,
      pagination: {
        total: parseInt(totalResult.rows[0].count),
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    logger.error('Error al obtener noticias:', error);
    next(error);
  }
};

// Obtener una noticia por ID
exports.getNoticiaById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('SELECT * FROM noticias WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Noticia no encontrada' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error al obtener noticia:', error);
    next(error);
  }
};

// Crear noticia (con imagen guardada en disco local)
exports.createNoticia = async (req, res, next) => {
  try {
    const { titulo, contenido, estado = 'borrador', categoria } = req.body;
    let imagen_url = null;
    if (req.file) {
      // Construir URL relativa al servidor
      imagen_url = `/uploads/noticias/${req.file.filename}`;
    }
    if (!titulo || !contenido) {
      return res.status(400).json({ success: false, message: 'Título y contenido son requeridos' });
    }
    const result = await db.query(
      `INSERT INTO noticias (titulo, contenido, estado, categoria, imagen_url)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [titulo, contenido, estado, categoria, imagen_url]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error al crear noticia:', error);
    next(error);
  }
};

// Actualizar noticia (con posibilidad de nueva imagen)
exports.updateNoticia = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { titulo, contenido, estado, categoria } = req.body;
    let imagen_url = req.body.imagen_url_actual; // para mantener la existente si no se sube nueva
    if (req.file) {
      imagen_url = `/uploads/noticias/${req.file.filename}`;
    }
    const result = await db.query(
      `UPDATE noticias 
       SET titulo = $1, contenido = $2, estado = $3, categoria = $4, imagen_url = $5, updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [titulo, contenido, estado, categoria, imagen_url, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Noticia no encontrada' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error al actualizar noticia:', error);
    next(error);
  }
};

// Eliminar noticia (borrado físico)
exports.deleteNoticia = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('DELETE FROM noticias WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Noticia no encontrada' });
    }
    res.json({ success: true, message: 'Noticia eliminada' });
  } catch (error) {
    logger.error('Error al eliminar noticia:', error);
    next(error);
  }
};