import request from 'supertest';

export interface TestFan {
  id: string;
  token: string;
  auth: { Authorization: string };
}

let counter = 0;

/** Signs up a new fan through the API. */
export async function signUpFan(baseUrl: string, name = 'Fan'): Promise<TestFan> {
  counter += 1;
  const res = await request(baseUrl)
    .post('/api/auth/signup')
    .send({ email: `fan${counter}@test.local`, password: 'fan-password-1', name });
  const token = res.body.token as string;
  return { id: res.body.user.id as string, token, auth: { Authorization: `Bearer ${token}` } };
}
