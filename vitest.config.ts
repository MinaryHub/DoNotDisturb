import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 하루를 통째로 돌리는 시나리오가 있어, 여럿이 함께 도는 기계에서는 기본 5초가 빠듯하다
    testTimeout: 20_000,
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
