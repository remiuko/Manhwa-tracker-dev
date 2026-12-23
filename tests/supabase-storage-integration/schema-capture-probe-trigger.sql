-- Disposable-only probe trigger attached to a managed Storage table.
CREATE TRIGGER manhwa_shelf_schema_capture_probe
AFTER UPDATE ON storage.objects
FOR EACH ROW
EXECUTE FUNCTION public.manhwa_shelf_schema_capture_probe();
