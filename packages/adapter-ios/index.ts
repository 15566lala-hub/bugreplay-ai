export default {
  platform: 'ios',
  select: '--udid',
  id: (_app: string, id: string) => id,
  // iOS has no general hardware back button. Require an explicit navigation control.
  back: null,
}
