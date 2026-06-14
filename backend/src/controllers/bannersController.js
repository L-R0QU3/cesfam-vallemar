const db = require('../config/database');
const logger = require('../config/logger');

// Obtener todos los banners (admin)
exports.getBanners = async (req, res, next) => {
  try {
    const result = await db.query('SELECT * FROM banners ORDER BY orden ASC, created_at DESC');
    res.json({ success: true, data: result.rows });
  } catch (error) {
    logger.error('Error al obtener banners:', error);
    next(error);
  }
};

// Obtener banners activos (frontend público)
exports.getBannersActivos = async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT * FROM banners 
       WHERE activo = true 
       ORDER BY orden ASC, created_at DESC`
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    logger.error('Error al obtener banners activos:', error);
    next(error);
  }
};

// Crear un banner
exports.createBanner = async (req, res, next) => {
  try {
    const { titulo, descripcion, imagen_url, enlace, orden, activo } = req.body;
    if (!titulo || !imagen_url) {
      return res.status(400).json({ success: false, message: 'Título e imagen son requeridos' });
    }
    const result = await db.query(
      `INSERT INTO banners (titulo, descripcion, imagen_url, enlace, orden, activo)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [titulo, descripcion, imagen_url, enlace, orden || 0, activo !== undefined ? activo : true]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error al crear banner:', error);
    next(error);
  }
};

// Actualizar banner
exports.updateBanner = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { titulo, descripcion, imagen_url, enlace, orden, activo } = req.body;
    const result = await db.query(
      `UPDATE banners 
       SET titulo = $1, descripcion = $2, imagen_url = $3, enlace = $4, orden = $5, activo = $6, updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [titulo, descripcion, imagen_url, enlace, orden, activo, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Banner no encontrado' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error al actualizar banner:', error);
    next(error);
  }
};

// Eliminar banner
exports.deleteBanner = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('DELETE FROM banners WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Banner no encontrado' });
    }
    res.json({ success: true, message: 'Banner eliminado' });
  } catch (error) {
    logger.error('Error al eliminar banner:', error);
    next(error);
  }
};