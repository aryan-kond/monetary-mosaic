/**
 * Passwords that appear in almost every list of leaked passwords. They all have 8 or more
 * characters, since anything shorter is already refused for being too short. Lower case.
 */
const COMMON = new Set([
  'password', 'password1', 'password12', 'password123', 'password1234', 'passw0rd', 'p@ssw0rd',
  'p@ssword', 'password@123', 'passpass', 'passw0rd1', '12345678', '123456789', '1234567890',
  '12341234', '123123123', '11111111', '00000000', '87654321', '987654321', '1q2w3e4r', '1qaz2wsx',
  'q1w2e3r4', 'qazwsxedc', 'qwertyui', 'qwertyuiop', 'qwerty123', 'qwerty1234', 'qwertyuiop123',
  'asdfghjk', 'asdfghjkl', 'zxcvbnm1', 'zxcvbnm123', 'abcd1234', 'abc12345', 'abcdefgh', 'abcdefghi',
  'iloveyou', 'iloveyou1', 'lovelove', 'loveme123', 'letmein1', 'letmein123', 'welcome1',
  'welcome123', 'welcome@123', 'admin123', 'admin@123', 'adminadmin', 'administrator', 'changeme',
  'changeme1', 'default1', 'login123', 'hello123', 'hellohello', 'freedom1', 'secret123',
  'testtest', 'test1234', 'test12345', 'guest123', 'computer', 'internet', 'security', 'football',
  'baseball', 'superman', 'batman123', 'trustno1', 'sunshine', 'princess', 'starwars', 'whatever',
  'shadow12', 'master123', 'michael1', 'jennifer', 'charlie1', 'mustang1', 'monkey123', 'dragon123',
  'flower123', 'hottie123', 'matrix12', 'mercedes', 'pokemon1', 'naruto123', 'cricket123',
  'india1234', 'india@123', 'monetarymosaic', 'mosaic123', 'monetary1',
]);

export function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  // The same character repeated, like "aaaaaaaa", is just as weak.
  return COMMON.has(lower) || /^(.)\1+$/u.test(lower);
}
