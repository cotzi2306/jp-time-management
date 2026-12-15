// hr-adms-service/app.test.js
const request = require('supertest');
const app = require('./app');

describe('ZKTeco ADMS Endpoint', () => {
  it('Debe responder HTTP 200 OK a las peticiones del reloj', async () => {
    const res = await request(app)
      .post('/iclock/cdata')
      .send("raw data test from device");
    
    expect(res.statusCode).toEqual(200);
    expect(res.text).toBe("OK");
  });
});