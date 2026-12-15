// hr-adms-service/server.js
const app = require('./app');
const logger = require('./logger');
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    logger.info(`HR ADMS Service escuchando en el puerto ${PORT}`);
});