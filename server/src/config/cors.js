export function createCorsOptions(allowedOrigins) {
  const exactOrigins = new Set(allowedOrigins);
  return {
    origin(requestOrigin, callback) {
      if (!requestOrigin || exactOrigins.has(requestOrigin)) return callback(null, true);
      return callback(new Error('Origin is not allowed by InterviewShield CORS policy.'));
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}
