// Simple delay script
console.log('Waiting for backend to initialize...');
setTimeout(() => {
  console.log('Starting frontend...');
  process.exit(0);
}, 3000);
