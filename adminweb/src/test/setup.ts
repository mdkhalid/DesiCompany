// Some dev machines set NODE_ENV=production globally; React must load its
// development build for @testing-library/react's act() to work.
declare const process: { env: { NODE_ENV?: string } };
process.env.NODE_ENV = 'test';

import '@testing-library/jest-dom';
