import NormalizarNombres from '../../../components/NormalizarNombres'
import { nombreUsuario, cambiosDeNombre } from '../../../lib/nombreUsuario'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'

import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'
import AppHeader from '../../../components/AppHeader'

function normalizarDniVendedor(valor: FormDataEntryValue | null): string | null {
  const dni = String(valor ?? '').trim()
  if (!dni) return null
  if (!/^[0-9]{7,8}$/.test(dni)) {
    throw new Error('El DNI del vendedor debe contener 7 u 8 dígitos, sin puntos ni espacios.')
  }
  return dni
}

type RolUsuario = 'ADMIN' | 'SUPERVISOR' | 'VENDEDOR' | 'TERRENO' | 'BBOO' | 'CADETERIA'

async function validarAdmin() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre, rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    profile.rol !== 'ADMIN'
  ) {
    redirect('/cotizador')
  }

  return {
    supabase,
    user,
    profile,
    adminClient: createAdminClient(),
  }
}

function validarRol(valor: string): RolUsuario {
  if (
    valor !== 'ADMIN' &&
    valor !== 'SUPERVISOR' &&
    valor !== 'VENDEDOR' &&
    valor !== 'TERRENO' &&
    valor !== 'BBOO' &&
    valor !== 'CADETERIA'
  ) {
    throw new Error('Rol de usuario inválido.')
  }

  return valor
}

export default async function AdminUsuariosPage() {
  const {
    supabase,
    user,
    profile,
    adminClient,
  } = await validarAdmin()

  const {
    data: usuarios,
    error,
  } = await supabase
    .from('profiles')
    .select(
      'id, nombre, vendedor, dni_vendedor, rol, activo, puede_gestionar_ventas, puede_origen_bot_ia_lc, debe_cambiar_password, created_at'
    )
    .order('nombre')

  if (error) {
    throw new Error(error.message)
  }

  const cambios = cambiosDeNombre(usuarios ?? [])

  async function aplicarNombres(ids: string[]) {
    'use server'
    const { adminClient: admin } = await validarAdmin()
    if (!Array.isArray(ids) || ids.length > 10) throw new Error('Selección inválida')
    // El navegador solo selecciona IDs. Los nombres provienen de la vista previa del servidor.
    const seleccion = cambios.filter(c => ids.includes(c.id))
    let aplicados = 0
    for (const {id, anterior, nuevo} of seleccion) {
      const actual = await admin.from('profiles').select('nombre').eq('id', id).single()
      if (actual.data?.nombre !== anterior) continue
      const auth = await admin.auth.admin.updateUserById(id, {user_metadata: {nombre: nuevo}})
      if (auth.error) continue
      // Auth puede haber sincronizado el nombre mediante un trigger.
      const perfil = await admin.from('profiles').update({nombre: nuevo})
        .eq('id', id).in('nombre', [anterior, nuevo]).select('nombre').single()
      if (perfil.data?.nombre === nuevo) aplicados++
    }
    return aplicados
  }

  /*
   * Traemos el email desde Supabase Auth.
   * La contraseña nunca se lee ni se muestra.
   */
  const {
    data: authData,
    error: errorAuthListado,
  } = await adminClient.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  })

  if (errorAuthListado) {
    throw new Error(errorAuthListado.message)
  }

  const emailPorId = new Map(
    authData.users.map((authUser) => [
      authUser.id,
      authUser.email ?? '',
    ])
  )

  /*
   * Para los usuarios inactivos consultamos si tienen actividad
   * operativa o histórica. La misma validación se repite dentro
   * de la Server Action antes de eliminar, para no depender de la UI.
   */
  const actividadPorId = new Map<string, boolean>()

  await Promise.all(
    (usuarios ?? [])
      .filter((usuario) => !usuario.activo)
      .map(async (usuario) => {
        const {
          data: tieneActividad,
          error: errorActividad,
        } = await adminClient.rpc(
          'usuario_tiene_actividad',
          { p_usuario_id: usuario.id }
        )

        if (errorActividad) {
          throw new Error(errorActividad.message)
        }

        actividadPorId.set(
          usuario.id,
          Boolean(tieneActividad)
        )
      })
  )

  /*
   * =====================================================
   * CREAR USUARIO
   * =====================================================
   */
  async function crearUsuario(
    formData: FormData
  ) {
    'use server'

    const { adminClient } =
      await validarAdmin()

    const nombre = nombreUsuario(String(formData.get('nombre') ?? ''))

    const vendedor = String(
      formData.get('vendedor') ?? ''
    ).trim()

    const email = String(
      formData.get('email') ?? ''
    )
      .trim()
      .toLowerCase()

    const password = String(
      formData.get('password') ?? ''
    )

    const rol =
      validarRol(
        String(formData.get('rol') ?? '')
      )

    const dniVendedor = normalizarDniVendedor(formData.get('dni_vendedor'))

    const esCadeteria = rol === 'CADETERIA'
    const vendedorEfectivo = esCadeteria ? null : vendedor
    const puedeGestionarVentas =
      !esCadeteria &&
      formData.get('puede_gestionar_ventas') === 'on'
    const puedeOrigenBotIaLc =
      !esCadeteria && vendedorEfectivo?.trim().toUpperCase().startsWith('L1 ') === true &&
      formData.get('puede_origen_bot_ia_lc') === 'on'

    if (
      !nombre ||
      ((rol === 'VENDEDOR' || rol === 'TERRENO') && !vendedor) ||
      !email ||
      !password
    ) {
      throw new Error(
        esCadeteria
          ? 'Nombre, email y contraseña son obligatorios.'
          : 'Nombre, Vendedor, email y contraseña son obligatorios.'
      )
    }

    if (password.length < 6) {
      throw new Error(
        'La contraseña debe tener al menos 6 caracteres.'
      )
    }

    const {
      data: nuevoUsuario,
      error: errorAuth,
    } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          nombre,
          vendedor: vendedorEfectivo,
          rol,
          puede_gestionar_ventas: puedeGestionarVentas,
          puede_origen_bot_ia_lc: puedeOrigenBotIaLc,
        },
      })

    if (errorAuth) {
      throw new Error(errorAuth.message)
    }

    if (!nuevoUsuario.user) {
      throw new Error(
        'No se pudo crear el usuario.'
      )
    }

    const { error: errorPerfil } =
      await adminClient
        .from('profiles')
        .insert({
          id: nuevoUsuario.user.id,
          nombre,
          vendedor: vendedorEfectivo,
          dni_vendedor: dniVendedor,
          rol,
          activo: true,
          puede_gestionar_ventas: puedeGestionarVentas,
          puede_origen_bot_ia_lc: puedeOrigenBotIaLc,
          debe_cambiar_password: true,
        })

    /*
     * Si falla profiles, eliminamos Auth
     * para no dejar una cuenta incompleta.
     */
    if (errorPerfil) {
      await adminClient.auth.admin.deleteUser(
        nuevoUsuario.user.id
      )

      throw new Error(
        errorPerfil.message
      )
    }

    revalidatePath('/admin/usuarios')
    redirect('/admin/usuarios')
  }

  /*
   * =====================================================
   * ACTUALIZAR USUARIO
   * =====================================================
   */
  async function actualizarUsuario(
    formData: FormData
  ) {
    'use server'

    const {
      user,
      adminClient,
    } = await validarAdmin()

    const id = String(
      formData.get('id') ?? ''
    )

    const email = String(
      formData.get('email') ?? ''
    )
      .trim()
      .toLowerCase()

    const vendedor = String(
      formData.get('vendedor') ?? ''
    ).trim()

    const rol =
      validarRol(
        String(formData.get('rol') ?? '')
      )

    const activo =
      formData.get('activo') === 'on'

    const dniVendedor = normalizarDniVendedor(formData.get('dni_vendedor'))

    const esCadeteria = rol === 'CADETERIA'
    const vendedorEfectivo = esCadeteria ? null : vendedor
    const puedeGestionarVentas =
      !esCadeteria &&
      formData.get('puede_gestionar_ventas') === 'on'
    const puedeOrigenBotIaLc =
      !esCadeteria && vendedorEfectivo?.trim().toUpperCase().startsWith('L1 ') === true &&
      formData.get('puede_origen_bot_ia_lc') === 'on'

    if (
      !id ||
      !email ||
      ((rol === 'VENDEDOR' || rol === 'TERRENO') && !vendedor)
    ) {
      throw new Error(
        esCadeteria
          ? 'Email es obligatorio.'
          : 'Email y Vendedor son obligatorios.'
      )
    }

    /*
     * El nombre es permanente: se recupera desde profiles y nunca
     * se toma como dato editable del formulario.
     */
    const {
      data: usuarioActual,
      error: errorUsuarioActual,
    } = await adminClient
      .from('profiles')
      .select('id, nombre')
      .eq('id', id)
      .maybeSingle()

    if (errorUsuarioActual) {
      throw new Error(errorUsuarioActual.message)
    }

    if (!usuarioActual) {
      throw new Error('El usuario ya no existe.')
    }

    const nombre = String(usuarioActual.nombre ?? '').trim()

    if (!nombre) {
      throw new Error('El usuario no tiene un Nombre válido en profiles.')
    }

    /*
     * Protección contra perder el propio ADMIN.
     */
    if (
      id === user.id &&
      (
        rol !== 'ADMIN' ||
        !activo
      )
    ) {
      throw new Error(
        'No podés quitar tu propio acceso de administrador.'
      )
    }

    /*
     * Primero actualizamos Auth.
     * Incluimos también rol y habilitación de gestión para que
     * cualquier sincronización existente mantenga los mismos valores.
     */
    const { error: errorMetadata } =
      await adminClient.auth.admin.updateUserById(
        id,
        {
          email,
          email_confirm: true,
          user_metadata: {
            nombre,
            vendedor: vendedorEfectivo,
            rol,
            puede_gestionar_ventas: puedeGestionarVentas,
            puede_origen_bot_ia_lc: puedeOrigenBotIaLc,
          },
        }
      )

    if (errorMetadata) {
      throw new Error(
        errorMetadata.message
      )
    }

    /*
     * Guardamos profiles al final.
     * De esta forma public.profiles queda como fuente definitiva
     * para permisos y configuración de la aplicación.
     */
    const { error: errorUpdate } =
      await adminClient
        .from('profiles')
        .update({
          nombre,
          vendedor: vendedorEfectivo,
          dni_vendedor: dniVendedor,
          rol,
          activo,
          puede_gestionar_ventas: puedeGestionarVentas,
          puede_origen_bot_ia_lc: puedeOrigenBotIaLc,
        })
        .eq('id', id)

    if (errorUpdate) {
      throw new Error(
        errorUpdate.message
      )
    }

    revalidatePath('/admin/usuarios')
    revalidatePath('/cotizador')
    revalidatePath('/ventas')
    redirect('/admin/usuarios')
  }

  /*
   * =====================================================
   * RESET ADMINISTRATIVO DE CONTRASEÑA
   * =====================================================
   *
   * El ADMIN asigna una contraseña temporal.
   * El perfil queda marcado para exigir cambio
   * en el siguiente inicio.
   */
  async function resetearPassword(
    formData: FormData
  ) {
    'use server'

    const {
      adminClient,
    } = await validarAdmin()

    const id = String(
      formData.get('id') ?? ''
    )

    const passwordTemporal = String(
      formData.get('password_temporal') ?? ''
    )

    if (!id) {
      throw new Error(
        'Usuario inválido.'
      )
    }

    if (passwordTemporal.length < 6) {
      throw new Error(
        'La contraseña temporal debe tener al menos 6 caracteres.'
      )
    }

    const {
      error: errorPassword,
    } =
      await adminClient.auth.admin.updateUserById(
        id,
        {
          password: passwordTemporal,
        }
      )

    if (errorPassword) {
      throw new Error(
        errorPassword.message
      )
    }

    const { error: errorPerfil } =
      await adminClient
        .from('profiles')
        .update({
          debe_cambiar_password: true,
        })
        .eq('id', id)

    if (errorPerfil) {
      throw new Error(
        errorPerfil.message
      )
    }

    revalidatePath('/admin/usuarios')
  }

  /*
   * =====================================================
   * ELIMINAR USUARIO
   * =====================================================
   *
   * Inactivar = suspensión temporal.
   * Eliminar = baja definitiva de Auth + profile.
   *
   * Solo puede eliminarse un usuario INACTIVO y sin
   * ninguna actividad operativa o histórica asociada.
   */
  async function eliminarUsuario(
    formData: FormData
  ) {
    'use server'

    const {
      user,
      adminClient,
    } = await validarAdmin()

    const id = String(
      formData.get('id') ?? ''
    )

    const confirmar = String(
      formData.get('confirmar') ?? ''
    )
      .trim()
      .toUpperCase()

    if (!id) {
      throw new Error(
        'Usuario inválido.'
      )
    }

    if (id === user.id) {
      throw new Error(
        'No podés eliminar el usuario administrador con el que estás conectado.'
      )
    }

    if (confirmar !== 'ELIMINAR') {
      throw new Error(
        'Escribí ELIMINAR para confirmar la baja definitiva.'
      )
    }

    /*
     * Validación obligatoria del estado actual del perfil.
     * No confiamos en el estado que mostró previamente la pantalla.
     */
    const {
      data: usuarioObjetivo,
      error: errorUsuarioObjetivo,
    } = await adminClient
      .from('profiles')
      .select('id, activo')
      .eq('id', id)
      .maybeSingle()

    if (errorUsuarioObjetivo) {
      throw new Error(
        errorUsuarioObjetivo.message
      )
    }

    if (!usuarioObjetivo) {
      throw new Error(
        'El usuario ya no existe.'
      )
    }

    if (usuarioObjetivo.activo) {
      throw new Error(
        'Solo se pueden eliminar definitivamente usuarios inactivos.'
      )
    }

    /*
     * La función de base de datos contempla todas las referencias
     * operativas e históricas definidas para profiles.id, incluso
     * aquellas cuyo FK usaría SET NULL.
     */
    const {
      data: tieneActividad,
      error: errorActividad,
    } = await adminClient.rpc(
      'usuario_tiene_actividad',
      { p_usuario_id: id }
    )

    if (errorActividad) {
      throw new Error(
        errorActividad.message
      )
    }

    if (tieneActividad) {
      throw new Error(
        'Este usuario tiene actividad o historial asociado y no puede eliminarse. Debe permanecer inactivo.'
      )
    }

    /*
     * Recién después de superar todas las validaciones eliminamos
     * la cuenta de Auth y luego aseguramos la baja de profiles.
     */
    const { error: errorDeleteAuth } =
      await adminClient.auth.admin.deleteUser(id)

    if (errorDeleteAuth) {
      throw new Error(
        errorDeleteAuth.message
      )
    }

    const { error: errorDeleteProfile } =
      await adminClient
        .from('profiles')
        .delete()
        .eq('id', id)

    if (errorDeleteProfile) {
      throw new Error(
        errorDeleteProfile.message
      )
    }

    revalidatePath('/admin/usuarios')
    redirect('/admin/usuarios')
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <AppHeader
        rol={profile.rol}
        usuario={profile.nombre?.trim() || user.email || 'Administrador'}
        actual="ADMIN"
      />
      <div className="pgl-contenedor max-w-6xl mx-auto px-4 py-6 sm:p-8">

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div>
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-slate-100">
              Usuarios
            </h2>

            <p className="text-sm text-gray-500 mt-1 dark:text-slate-400">
              Administrá usuarios, email de acceso, vendedor operativo, roles y accesos.
            </p>
          </div>

          <a
            href="/admin"
            className="text-sm text-gray-600 hover:text-gray-900 dark:text-slate-300 dark:hover:text-slate-100"
          >
            Volver al administrador
          </a>
        </div>

        {/* ==================================================
            NUEVO USUARIO
        ================================================== */}

        <NormalizarNombres cambios={cambios} aplicarAction={aplicarNombres} />

        <form
          action={crearUsuario}
          className="bg-white border border-gray-200 rounded-xl p-5 mb-6 dark:bg-slate-800 dark:border-slate-700"
        >
          <h3 className="text-lg font-semibold text-gray-900 mb-4 dark:text-slate-100">
            Nuevo usuario
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                Nombre
              </label>

              <input
                type="text"
                name="nombre"
                placeholder="Oscar Canderle"
                required
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                Vendedor (no aplica a Cadetería)
              </label>

              <input
                type="text"
                name="vendedor"
                placeholder="Nomenclatura exacta para Sheets"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                DNI vendedor (opcional)
              </label>
              <input
                type="text"
                name="dni_vendedor"
                inputMode="numeric"
                pattern="[0-9]{7,8}"
                maxLength={8}
                placeholder="7 u 8 dígitos"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                Email
              </label>

              <input
                type="email"
                name="email"
                required
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                Contraseña inicial
              </label>

              <input
                type="password"
                name="password"
                minLength={6}
                required
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                Rol
              </label>

              <select
                name="rol"
                defaultValue="VENDEDOR"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="VENDEDOR">
                  Vendedor
                </option>

                <option value="SUPERVISOR">
                  Supervisor
                </option>

                <option value="ADMIN">
                  Administrador
                </option>

                <option value="TERRENO">
                  Terreno
                </option>

                <option value="BBOO">
                  BBOO
                </option>
                <option value="CADETERIA">
                  Cadetería
                </option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 mt-4 text-sm text-gray-700 dark:text-slate-200">
            <input
              type="checkbox"
              name="puede_gestionar_ventas"
            />
            Habilitado para gestionar ventas
          </label>

          <label className="flex items-center gap-2 mt-2 text-sm text-gray-700 dark:text-slate-200"><input type="checkbox" name="puede_origen_bot_ia_lc" /> Habilitado para origen BOT IA LC (solo L1)</label>

          <div className="flex justify-end mt-4">
            <button
              type="submit"
              className="bg-red-600 hover:bg-red-700 text-white font-semibold px-5 py-2 rounded-lg"
            >
              Crear usuario
            </button>
          </div>
        </form>

        {/* ==================================================
            USUARIOS EXISTENTES
        ================================================== */}

        <div className="space-y-4">
          {usuarios &&
          usuarios.length > 0 ? (
            usuarios.map((usuario) => {
              const email =
                emailPorId.get(usuario.id) ?? ''

              return (
                <div
                  key={usuario.id}
                  className="bg-white border border-gray-200 rounded-xl p-4 dark:bg-slate-800 dark:border-slate-700"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-2 mb-4">
                    <div>
                      <div className="font-semibold text-gray-900 dark:text-slate-100">
                        {usuario.nombre}
                      </div>

                      <div className="text-sm text-gray-500 dark:text-slate-400">
                        {email || 'Email no disponible'}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span
                        className={
                          usuario.activo
                            ? 'px-2 py-1 rounded-full bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-400'
                            : 'px-2 py-1 rounded-full bg-gray-100 text-gray-500 dark:bg-slate-700 dark:text-slate-400'
                        }
                      >
                        {usuario.activo
                          ? 'ACTIVO'
                          : 'INACTIVO'}
                      </span>

                      {usuario.puede_gestionar_ventas && (
                        <span className="px-2 py-1 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-400">
                          GESTIONA VENTAS
                        </span>
                      )}

                      {usuario.debe_cambiar_password && (
                        <span className="px-2 py-1 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400">
                          CAMBIO DE CLAVE PENDIENTE
                        </span>
                      )}
                    </div>
                  </div>

                  {/* EDITAR / ACTIVAR */}
                  <form
                    action={actualizarUsuario}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:items-end"
                  >
                    <input
                      type="hidden"
                      name="id"
                      value={usuario.id}
                    />

                    <div>
                      <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                        Nombre
                      </label>

                      <input
                        type="text"
                        value={usuario.nombre ?? ''}
                        readOnly
                        aria-readonly="true"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2 bg-gray-100 text-gray-600 cursor-not-allowed dark:border-slate-700 dark:bg-slate-700 dark:text-slate-300"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                        Email / acceso
                      </label>

                      <input
                        type="email"
                        name="email"
                        defaultValue={email}
                        required
                        autoComplete="off"
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                        Vendedor (no aplica a Cadetería)
                      </label>

                      <input
                        type="text"
                        name="vendedor"
                        defaultValue={
                          usuario.vendedor ?? ''
                        }
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                        DNI vendedor
                      </label>
                      <input
                        type="text"
                        name="dni_vendedor"
                        inputMode="numeric"
                        pattern="[0-9]{7,8}"
                        maxLength={8}
                        defaultValue={usuario.dni_vendedor ?? ''}
                        placeholder="7 u 8 dígitos"
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-gray-500 mb-1 dark:text-slate-400">
                        Rol
                      </label>

                      <select
                        name="rol"
                        defaultValue={
                          usuario.rol
                        }
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="VENDEDOR">
                          Vendedor
                        </option>

                        <option value="SUPERVISOR">
                          Supervisor
                        </option>

                        <option value="ADMIN">
                          Administrador
                        </option>

                        <option value="TERRENO">
                          Terreno
                        </option>

                        <option value="BBOO">
                          BBOO
                        </option>
                        <option value="CADETERIA">
                          Cadetería
                        </option>
                      </select>
                    </div>

                    <label className="flex items-center gap-2 text-sm text-gray-700 lg:pb-2 dark:text-slate-200">
                      <input
                        type="checkbox"
                        name="activo"
                        defaultChecked={
                          usuario.activo
                        }
                      />

                      Activo
                    </label>

                    <label className="flex items-center gap-2 text-sm text-gray-700 lg:pb-2 dark:text-slate-200">
                      <input
                        type="checkbox"
                        name="puede_gestionar_ventas"
                        defaultChecked={
                          usuario.puede_gestionar_ventas
                        }
                      />

                      Gestiona ventas
                    </label>

                    <label className="flex items-center gap-2 text-sm text-gray-700 lg:pb-2 dark:text-slate-200"><input type="checkbox" name="puede_origen_bot_ia_lc" defaultChecked={usuario.puede_origen_bot_ia_lc === true} /> Origen BOT IA LC (solo L1)</label>

                    <button
                      type="submit"
                      className="bg-red-600 hover:bg-red-700 text-white font-semibold px-4 py-2 rounded-lg"
                    >
                      Guardar
                    </button>
                  </form>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-4 pt-4 border-t border-gray-100 dark:border-slate-700">
                    {/* RESET PASSWORD */}
                    <form
                      action={resetearPassword}
                      className="flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="hidden"
                        name="id"
                        value={usuario.id}
                      />

                      <input
                        type="password"
                        name="password_temporal"
                        minLength={6}
                        required
                        placeholder="Nueva contraseña temporal"
                        className="flex-1 border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      />

                      <button
                        type="submit"
                        className="border border-amber-300 text-amber-700 hover:bg-amber-50 font-medium px-4 py-2 rounded-lg dark:border-amber-800 dark:text-amber-400 dark:hover:bg-amber-950"
                      >
                        Resetear contraseña
                      </button>
                    </form>

                    {/* ELIMINAR */}
                    {usuario.id === user.id ? (
                      <div className="text-xs text-gray-400 flex items-center dark:text-slate-400">
                        Usuario administrador actualmente conectado. No puede eliminarse.
                      </div>
                    ) : usuario.activo ? (
                      <div className="text-xs text-gray-400 flex items-center dark:text-slate-400">
                        Para eliminarlo definitivamente, primero debe quedar INACTIVO.
                      </div>
                    ) : actividadPorId.get(usuario.id) ? (
                      <div className="text-xs text-amber-700 flex items-center dark:text-amber-400">
                        Tiene actividad o historial asociado. Debe conservarse INACTIVO.
                      </div>
                    ) : (
                      <form
                        action={eliminarUsuario}
                        className="flex flex-col sm:flex-row gap-2"
                      >
                        <input
                          type="hidden"
                          name="id"
                          value={usuario.id}
                        />

                        <input
                          type="text"
                          name="confirmar"
                          required
                          placeholder='Escribí ELIMINAR'
                          className="flex-1 border border-red-200 rounded-lg px-3 py-2 bg-white text-gray-900 dark:border-red-800 dark:bg-slate-900 dark:text-slate-100"
                        />

                        <button
                          type="submit"
                          className="border border-red-300 text-red-700 hover:bg-red-50 font-medium px-4 py-2 rounded-lg dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950"
                        >
                          Eliminar usuario
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              )
            })
          ) : (
            <div className="bg-white border border-gray-200 rounded-xl p-8 text-center text-gray-500 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400">
              No hay usuarios registrados.
            </div>
          )}
        </div>

      </div>
    </main>
  )
}
