export const dateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
};


export const isValidEmail = (email) => {
  const atIndex = email.indexOf("@");
  if (atIndex <= 0 || atIndex !== email.lastIndexOf("@") || /\s/.test(email)) {
    return false;
  }

  const dotIndex = email.indexOf(".", atIndex + 2);
  return dotIndex !== -1 && dotIndex < email.length - 1;
};