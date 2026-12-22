// Usuario: the door to the person's page in Equipo leads, and the settings of
// their own screen stay out: nobody opens a user for them.
export default {
  panels: [
    {
      key: 'persona',
      at: 'hero',
      load: () => import('@/components/documentos/persona/UsuarioPanel.vue'),
      when: (record) => record.doc?.user_type === 'System User',
    },
  ],
  hideData: [
    'username',
    'time_zone',
    'desk_theme',
    'code_editor_type',
    'language',
    'email',
    'full_name',
    'default_workspace',
    'default_app',
    'search_bar',
    'list_sidebar',
    'form_sidebar',
    'dock_mode',
    'api_key',
    'module_profile',
    'document_follow_frequency',
    'simultaneous_sessions',
    'last_ip',
    'user_type',
    'login_after',
    'login_before',
  ],
}
