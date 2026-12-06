package com.reform.platform.common;
import java.util.Map;
import java.util.UUID;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.server.ResponseStatusException;
public final class Api {
  private Api() {}
  public static <T> Map<String,T> data(T value) { return Map.of("data", value); }
  public static Map<String,Object> error(String code, String message) {
    return Map.of("error", Map.of("code",code,"message",message,"requestId",UUID.randomUUID().toString()));
  }
  @RestControllerAdvice
  public static class Errors {
    @ExceptionHandler(ResponseStatusException.class)
    public Map<String,Object> status(ResponseStatusException ex, HttpServletResponse response) {
      response.setStatus(ex.getStatusCode().value());
      return error("HTTP_"+ex.getStatusCode().value(), ex.getReason()==null?"请求失败":ex.getReason());
    }
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public Map<String,Object> validation(HttpServletResponse response) {
      response.setStatus(400); return error("INVALID_INPUT","请求参数不完整或不合法");
    }
    @ExceptionHandler({org.springframework.web.bind.ServletRequestBindingException.class,
        org.springframework.http.converter.HttpMessageNotReadableException.class,
        org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class})
    public Map<String,Object> malformed(HttpServletResponse response){response.setStatus(400);return error("INVALID_INPUT","请求参数不完整或格式不正确");}
    @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
    public Map<String,Object> oversized(HttpServletResponse response){response.setStatus(413);return error("FILE_TOO_LARGE","上传文件超过大小限制");}
    @ExceptionHandler(org.springframework.dao.DuplicateKeyException.class)
    public Map<String,Object> duplicate(HttpServletResponse response){response.setStatus(409);return error("DUPLICATE_RECORD","记录已存在，请刷新后重试");}
    @ExceptionHandler(Exception.class)
    public Map<String,Object> unexpected(Exception ex, HttpServletResponse response) {
      response.setStatus(500);
      org.slf4j.LoggerFactory.getLogger(Errors.class).error("Request failed: {}",ex.getClass().getSimpleName());
      return error("INTERNAL_ERROR","服务暂时不可用，请稍后重试");
    }
  }
}
