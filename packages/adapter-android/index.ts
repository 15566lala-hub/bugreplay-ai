export default {
  platform: 'android',
  select: '--serial',
  // Android exposes full resource IDs when an XML view has a resource name.
  id: (app: string, id: string) => (id.startsWith(':id/') ? app + id : id),
  back: ['back'],
}
