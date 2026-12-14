<?php

namespace App\Support;

use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class Api
{
    public static function camel(mixed $value): mixed
    {
        if ($value instanceof \DateTimeInterface) {
            return $value->format(DATE_ATOM);
        }
        if ($value instanceof Arrayable) {
            $value = $value->toArray();
        }
        if (is_object($value)) {
            $value = (array) $value;
        }
        if (! is_array($value)) {
            return $value;
        }
        $result = [];
        foreach ($value as $key => $item) {
            $result[is_string($key) ? Str::camel($key) : $key] = self::camel($item);
        }

        return $result;
    }

    public static function snake(array $value): array
    {
        return collect($value)->mapWithKeys(fn ($item, $key) => [Str::snake($key) => $item])->all();
    }

    public static function ok(mixed $data = null, int $status = 200, bool $camel = true)
    {
        return response()->json(['data' => $camel ? self::camel($data) : $data, 'message' => 'Operación exitosa', 'statusCode' => $status], $status);
    }

    public static function invalid(ValidationException $exception)
    {
        $validator = $exception->validator;
        $errors = collect($exception->errors())->map(fn ($messages, $field) => array_map(
            fn ($message) => preg_match('/^validation\.[a-z_]+(?:\.[a-z_]+)*$/', $message)
                ? trans('validation.invalid_field', ['attribute' => $validator->getDisplayableAttribute($field)], 'es')
                : $message,
            $messages,
        ));

        return response()->json([
            'statusCode' => 422,
            'message' => $errors->flatten()->all(),
            'errors' => $errors,
            'validationRules' => (object) collect($validator->failed())->map(
                fn ($rules) => array_map(Str::snake(...), array_keys($rules)),
            )->all(),
        ], 422);
    }

    public static function page($query, $request, ?callable $map = null): array
    {
        $limit = max(1, min(100, (int) $request->input('limit', 20)));
        $page = $query->paginate($limit, ['*'], 'page', max(1, (int) $request->input('page', 1)));
        $items = $map ? $page->getCollection()->map($map)->all() : $page->items();

        return ['data' => $items, 'meta' => ['totalItems' => $page->total(), 'itemCount' => count($items), 'itemsPerPage' => $limit, 'totalPages' => $page->lastPage(), 'currentPage' => $page->currentPage()]];
    }
}
