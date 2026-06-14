const express = require('express');
const router = express.Router();
const noticiasController = require('../controllers/noticiasController');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const upload = require('../middleware/uploadNoticias'); // ← middleware para subir imágenes

// Rutas públicas
router.get('/', noticiasController.getNoticias);
router.get('/:id', noticiasController.getNoticiaById);

// Rutas protegidas (admin)
router.post('/', authenticate, authorize('admin'), upload.single('imagen'), noticiasController.createNoticia);
router.put('/:id', authenticate, authorize('admin'), upload.single('imagen'), noticiasController.updateNoticia);
router.delete('/:id', authenticate, authorize('admin'), noticiasController.deleteNoticia);

module.exports = router;