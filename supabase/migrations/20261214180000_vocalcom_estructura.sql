BEGIN;
CREATE TABLE public.vocalcom_importaciones (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tipo text NOT NULL CHECK (tipo IN ('chatbot','ventas','prospectos')),
 archivo text NOT NULL,
 usuario_id uuid NOT NULL,
 iniciado_en timestamptz NOT NULL DEFAULT now(),
 finalizado_en timestamptz,
 estado text NOT NULL DEFAULT 'procesando' CHECK (estado IN ('procesando','completado','error')),
 leidos integer NOT NULL DEFAULT 0 CHECK (leidos >= 0),
 nuevos integer NOT NULL DEFAULT 0 CHECK (nuevos >= 0),
 actualizados integer NOT NULL DEFAULT 0 CHECK (actualizados >= 0),
 sin_cambios integer NOT NULL DEFAULT 0 CHECK (sin_cambios >= 0),
 duplicados integer NOT NULL DEFAULT 0 CHECK (duplicados >= 0),
 rechazados integer NOT NULL DEFAULT 0 CHECK (rechazados >= 0)
);
CREATE INDEX vocalcom_importaciones_tipo_fecha_idx ON public.vocalcom_importaciones(tipo, iniciado_en DESC);


CREATE TABLE public.vocalcom_chatbot (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 fecha timestamptz NOT NULL,
 customerid text NOT NULL CHECK (btrim(customerid) <> ''),
 entidadnombre text,
 campania text NOT NULL CHECK (btrim(campania) <> ''),
 telefono text NOT NULL CHECK (btrim(telefono) <> ''),
 clicktowhatsapp text,
 ventachatbot text,
 ventavendedores text,
 telefono_normalizado text,
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 importacion_id bigint NOT NULL REFERENCES public.vocalcom_importaciones(id),
 UNIQUE (customerid, campania, telefono, fecha)
);

CREATE INDEX vocalcom_chatbot_fecha_idx ON public.vocalcom_chatbot (fecha);

CREATE INDEX vocalcom_chatbot_campania_idx ON public.vocalcom_chatbot (campania);

CREATE INDEX vocalcom_chatbot_telefono_normalizado_idx ON public.vocalcom_chatbot (telefono_normalizado);

CREATE TABLE public.vocalcom_ventas (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 idventa1 text NOT NULL CHECK (btrim(idventa1) <> ''),
 fechaventa timestamptz,
 indice text,
 tiponegocio text,
 id_estado text,
 tipo_estado text,
 tipificacion text,
 detalle_estado text,
 subdetalle_estado text,
 nombre1 text,
 apellido1 text,
 tipodoc text,
 documento text,
 email text,
 fechanac date,
 cp text,
 provincia1 text,
 localidad1 text,
 domicilio text,
 numero text,
 piso text,
 departamento text,
 empresaactual text,
 nim text,
 telporta text,
 idvendedor text,
 nombrevendedor text,
 codigopromocion text,
 codigoplan text,
 descripcionplan text,
 provinciaentrega text,
 localidadentrega text,
 entregadomicilio text,
 campania1 text,
 obs text,
 fecha_stealth date,
 fecha_inicio_stealth date,
 agrupamiento_stealth text,
 estado_stealth text,
 nim_normalizado text,
 telporta_normalizado text,
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 importacion_id bigint NOT NULL REFERENCES public.vocalcom_importaciones(id),
 UNIQUE (idventa1)
);

CREATE INDEX vocalcom_ventas_fechaventa_idx ON public.vocalcom_ventas (fechaventa);

CREATE INDEX vocalcom_ventas_indice_idx ON public.vocalcom_ventas (indice);

CREATE INDEX vocalcom_ventas_idvendedor_idx ON public.vocalcom_ventas (idvendedor);

CREATE INDEX vocalcom_ventas_campania1_idx ON public.vocalcom_ventas (campania1);

CREATE INDEX vocalcom_ventas_nim_normalizado_idx ON public.vocalcom_ventas (nim_normalizado);

CREATE INDEX vocalcom_ventas_telporta_normalizado_idx ON public.vocalcom_ventas (telporta_normalizado);

CREATE TABLE public.vocalcom_prospectos (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 fecha_ingreso timestamptz,
 indice text NOT NULL CHECK (btrim(indice) <> ''),
 telefonokiosco text,
 razon_social text,
 telefono text,
 nombre text,
 apellido text,
 mail text,
 dni_prospecto_customer text,
 obs text,
 ult_estado text,
 ult_actualizacion timestamptz,
 venta_realizada text,
 vendedor text,
 ult_estado_stealth text,
 negocio_text text,
 fecha_llamada timestamptz,
 campania text,
 tiempo_de_conversacion text,
 agente text,
 calificacion text,
 telefono_normalizado text,
 telefonokiosco_normalizado text,
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 importacion_id bigint NOT NULL REFERENCES public.vocalcom_importaciones(id),
 UNIQUE (indice)
);

CREATE INDEX vocalcom_prospectos_fecha_ingreso_idx ON public.vocalcom_prospectos (fecha_ingreso);

CREATE INDEX vocalcom_prospectos_vendedor_idx ON public.vocalcom_prospectos (vendedor);

CREATE INDEX vocalcom_prospectos_campania_idx ON public.vocalcom_prospectos (campania);

CREATE INDEX vocalcom_prospectos_telefono_normalizado_idx ON public.vocalcom_prospectos (telefono_normalizado);

CREATE INDEX vocalcom_prospectos_telefonokiosco_normalizado_idx ON public.vocalcom_prospectos (telefonokiosco_normalizado);

ALTER TABLE public.vocalcom_importaciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vocalcom_importaciones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.vocalcom_importaciones TO service_role;
REVOKE ALL ON SEQUENCE public.vocalcom_importaciones_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.vocalcom_importaciones_id_seq TO service_role;

ALTER TABLE public.vocalcom_chatbot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vocalcom_chatbot FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.vocalcom_chatbot TO service_role;
REVOKE ALL ON SEQUENCE public.vocalcom_chatbot_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.vocalcom_chatbot_id_seq TO service_role;

ALTER TABLE public.vocalcom_ventas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vocalcom_ventas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.vocalcom_ventas TO service_role;
REVOKE ALL ON SEQUENCE public.vocalcom_ventas_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.vocalcom_ventas_id_seq TO service_role;

ALTER TABLE public.vocalcom_prospectos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vocalcom_prospectos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.vocalcom_prospectos TO service_role;
REVOKE ALL ON SEQUENCE public.vocalcom_prospectos_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.vocalcom_prospectos_id_seq TO service_role;

COMMIT;
