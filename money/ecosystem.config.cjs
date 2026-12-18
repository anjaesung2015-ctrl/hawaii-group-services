// 하와이 헬퍼 (pm2 이름은 예전 그대로 money). OWNER_PHONES = 이 번호로 가입하면 바로 승인 + 대표
module.exports = {
  apps: [{
    name: 'money',
    script: 'server.js',
    cwd: __dirname,
    max_memory_restart: '100M',
    env: { PORT: 6070, COOKIE_PATH: '/workout', SECURE_COOKIE: '1', OWNER_PHONES: '88012222' },
  }],
};
